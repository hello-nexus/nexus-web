// CPace-X25519-SHA512 on WebCrypto with fixed-limb TypeScript Elligator 2.
// Spec: draft-irtf-cfrg-cpace-21 (IR mode) and Nexus Assist Spec v3 Sections 3.1, 3.2, 8.2.

import { elligator2Curve25519Bytes } from './elligator2.ts';
import {
  DSI_X25519,
  SHA512_BLOCK_BYTES,
  buildIskPreimageIr,
  copyBytes,
  generatorString,
  isAllZero,
  sha512,
  wipeBytes,
} from './encoding.ts';
import { AssistCryptoError } from './errors.ts';

export interface CPaceStartParams {
  prs: Uint8Array;
  ci: Uint8Array;
  sid: Uint8Array;
  ad: Uint8Array;
}

export interface CPaceSession {
  /** Fresh 32-byte ephemeral CPace public share (Ya for initiator, Yb for responder). */
  readonly publicShare: Uint8Array<ArrayBuffer>;
  /**
   * Single-use completion. Computes K = scalar_mult_vfy(y, peerPublicShare),
   * hashes the IR transcript into ISK, imports ISK directly into a non-extractable
   * HKDF CryptoKey, and wipes all intermediate secret buffers.
   */
  finish(peerPublicShare: Uint8Array, peerAd: Uint8Array): Promise<CryptoKey>;
  /** Releases key references and wipes buffered session inputs. */
  dispose(): void;
}

/**
 * Probes native WebCrypto X25519 support (Chrome 133+, Firefox 130+, Safari 17.0+).
 * Returns false if the engine lacks X25519 generateKey/importKey/deriveBits.
 */
export async function probeX25519Support(): Promise<boolean> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return false;
  }
  try {
    const kp = (await crypto.subtle.generateKey(
      { name: 'X25519' },
      false,
      ['deriveBits'],
    )) as CryptoKeyPair;
    const basepoint = new Uint8Array(new ArrayBuffer(32));
    basepoint[0] = 9;
    const pub = await crypto.subtle.importKey(
      'raw',
      basepoint,
      { name: 'X25519' },
      false,
      [],
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'X25519', public: pub },
      kp.privateKey,
      256,
    );
    const out = new Uint8Array(bits);
    const ok = out.length === 32 && !isAllZero(out);
    wipeBytes(out);
    return ok;
  } catch {
    return false;
  }
}

/**
 * G_X25519.scalar_mult_vfy(y, point) via WebCrypto X25519 deriveBits.
 *
 * Copies pointBytes and clears bit 255 on the copy before importKey('raw') so
 * Firefox/NSS accepts valid non-canonical high-bit points while callers retain
 * the raw wire bytes for transcript hashing. Treats every WebCrypto importKey
 * or deriveBits error (DataError, OperationError, etc.) as a hard abort and
 * keeps a constant-time all-zero check as defense-in-depth.
 */
export async function x25519ScalarMultVfy(
  privateKey: CryptoKey,
  pointBytes: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  if (pointBytes.length !== 32) {
    throw new AssistCryptoError('INVALID_INPUT', `Expected 32-byte X25519 point, got ${pointBytes.length}`);
  }
  const masked = copyBytes(pointBytes);
  masked[31] &= 0x7f;

  let out: Uint8Array<ArrayBuffer> | null = null;
  try {
    const pubKey = await crypto.subtle.importKey(
      'raw',
      masked,
      { name: 'X25519' },
      false,
      [],
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'X25519', public: pubKey },
      privateKey,
      256,
    );
    out = new Uint8Array(bits);
  } catch (err) {
    wipeBytes(out);
    throw new AssistCryptoError('CPACE_ABORT', 'X25519 scalar multiplication failed', { cause: err });
  } finally {
    wipeBytes(masked);
  }

  if (out.length !== 32 || isAllZero(out)) {
    wipeBytes(out);
    throw new AssistCryptoError('CPACE_ABORT', 'X25519 low-order point produced all-zero shared point');
  }
  return out;
}

/**
 * Internal helper: computes CPace generator g = calculate_generator(PRS, CI, sid)
 * and wipes all intermediate buffers (genStr, SHA-512 hash). Caller must wipe g.
 */
export async function calculateGeneratorBytes(
  prs: Uint8Array,
  ci: Uint8Array,
  sid: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const genStr = generatorString(DSI_X25519, prs, ci, sid, SHA512_BLOCK_BYTES);
  let hash: Uint8Array<ArrayBuffer> | null = null;
  try {
    hash = await sha512(genStr);
    return elligator2Curve25519Bytes(hash.subarray(0, 32));
  } finally {
    wipeBytes(genStr);
    wipeBytes(hash);
  }
}

async function generateEphemeralX25519PrivateKey(): Promise<CryptoKey> {
  try {
    const kp = (await crypto.subtle.generateKey(
      { name: 'X25519' },
      false,
      ['deriveBits'],
    )) as CryptoKeyPair;
    return kp.privateKey;
  } catch (err) {
    throw new AssistCryptoError('UNSUPPORTED_ENGINE', 'WebCrypto X25519 generateKey failed', { cause: err });
  }
}

async function startRole(
  role: 'initiator' | 'responder',
  params: CPaceStartParams,
): Promise<CPaceSession> {
  if (params.prs.length === 0) {
    throw new AssistCryptoError('INVALID_INPUT', 'CPace PRS must be non-empty');
  }
  if (params.ci.length === 0) {
    throw new AssistCryptoError('INVALID_INPUT', 'CPace CI must be non-empty');
  }
  if (params.sid.length === 0) {
    throw new AssistCryptoError('INVALID_INPUT', 'CPace sid must be non-empty');
  }

  // Synchronously snapshot all mutable caller buffers before any await.
  const prsCopy = copyBytes(params.prs);
  const ciCopy = copyBytes(params.ci);
  const sidCopy = copyBytes(params.sid);
  const adCopy = copyBytes(params.ad);

  let g: Uint8Array<ArrayBuffer> | null = null;
  let privateKey: CryptoKey | null = null;
  let ownPublicShare: Uint8Array<ArrayBuffer> | null = null;

  try {
    g = await calculateGeneratorBytes(prsCopy, ciCopy, sidCopy);
    privateKey = await generateEphemeralX25519PrivateKey();
    ownPublicShare = await x25519ScalarMultVfy(privateKey, g);
  } catch (err) {
    privateKey = null;
    wipeBytes(ownPublicShare);
    wipeBytes(sidCopy);
    wipeBytes(adCopy);
    throw err;
  } finally {
    wipeBytes(prsCopy);
    wipeBytes(ciCopy);
    wipeBytes(g);
  }

  const publicShareOut = copyBytes(ownPublicShare);
  const internalShare = ownPublicShare;
  let consumed = false;
  let disposed = false;
  let inFlight = false;

  return {
    get publicShare(): Uint8Array<ArrayBuffer> {
      return copyBytes(publicShareOut);
    },

    async finish(peerPublicShare: Uint8Array, peerAd: Uint8Array): Promise<CryptoKey> {
      // Synchronous single-use guard before any await.
      if (consumed || disposed || !privateKey) {
        throw new AssistCryptoError('SESSION_CONSUMED', 'CPace session already finished or disposed');
      }
      consumed = true;
      inFlight = true;

      const key = privateKey;
      privateKey = null;

      if (peerPublicShare.length !== 32) {
        inFlight = false;
        wipeBytes(sidCopy);
        wipeBytes(adCopy);
        wipeBytes(internalShare);
        throw new AssistCryptoError(
          'INVALID_INPUT',
          `Expected 32-byte peer public share, got ${peerPublicShare.length}`,
        );
      }

      // Synchronously snapshot peer inputs before any await.
      const peerShareCopy = copyBytes(peerPublicShare);
      const peerAdCopy = copyBytes(peerAd);

      let k: Uint8Array<ArrayBuffer> | null = null;
      let preimage: Uint8Array<ArrayBuffer> | null = null;
      let isk: Uint8Array<ArrayBuffer> | null = null;

      try {
        k = await x25519ScalarMultVfy(key, peerShareCopy);
        if (disposed) {
          throw new AssistCryptoError('SESSION_CONSUMED', 'CPace session disposed during finish');
        }
        const ya = role === 'initiator' ? internalShare : peerShareCopy;
        const adA = role === 'initiator' ? adCopy : peerAdCopy;
        const yb = role === 'initiator' ? peerShareCopy : internalShare;
        const adB = role === 'initiator' ? peerAdCopy : adCopy;

        preimage = buildIskPreimageIr(sidCopy, k, ya, adA, yb, adB);
        isk = await sha512(preimage);
        if (disposed) {
          throw new AssistCryptoError('SESSION_CONSUMED', 'CPace session disposed during finish');
        }

        const hkdfKey = await crypto.subtle.importKey(
          'raw',
          isk,
          'HKDF',
          false,
          ['deriveKey', 'deriveBits'],
        );
        if (disposed) {
          throw new AssistCryptoError('SESSION_CONSUMED', 'CPace session disposed during finish');
        }
        return hkdfKey;
      } finally {
        inFlight = false;
        wipeBytes(k);
        wipeBytes(preimage);
        wipeBytes(isk);
        wipeBytes(peerShareCopy);
        wipeBytes(peerAdCopy);
        wipeBytes(sidCopy);
        wipeBytes(adCopy);
        wipeBytes(internalShare);
      }
    },

    dispose(): void {
      disposed = true;
      consumed = true;
      privateKey = null;
      // If finish() is currently in flight, it owns the buffers, checks `disposed`
      // after its current await, rejects with SESSION_CONSUMED, and wipes them in finally.
      if (!inFlight) {
        wipeBytes(sidCopy);
        wipeBytes(adCopy);
        wipeBytes(internalShare);
      }
    },
  };
}

export function startCPaceInitiator(params: CPaceStartParams): Promise<CPaceSession> {
  return startRole('initiator', params);
}

export function startCPaceResponder(params: CPaceStartParams): Promise<CPaceSession> {
  return startRole('responder', params);
}
