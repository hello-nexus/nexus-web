// Session key schedules (initial epoch 0 and PSK+DH resumption epoch N >= 1)
// and key confirmation tag helpers.
// Spec: Nexus Assist Handshake & Lease Spec v3 Sections 3.7, 4.2, 8.2.
//
// All derived CryptoKeys are non-extractable. Every HMAC-SHA256 deriveKey call
// passes explicit { name: 'HMAC', hash: 'SHA-256', length: 256 } so Node.js and
// browser engines derive 256-bit keys matching .NET HKDF.DeriveKey(..., 32).

import { x25519ScalarMultVfy } from './cpace.ts';
import { ascii, concatBytes, copyBytes, isAllZero, wipeBytes } from './encoding.ts';
import { AssistCryptoError } from './errors.ts';

// Epoch 0 HKDF info labels (Section 3.7)
const INFO_KC_B = ascii('nexus-assist-v3-kc-console-to-pc');
const INFO_KC_A = ascii('nexus-assist-v3-kc-pc-to-console');
const INFO_REST_C2H = ascii('nexus-assist-v3-rest-c2h');
const INFO_REST_H2C = ascii('nexus-assist-v3-rest-h2c');
const INFO_LIVE_C2H = ascii('nexus-assist-v3-live-c2h');
const INFO_LIVE_H2C = ascii('nexus-assist-v3-live-h2c');
const INFO_RESUME_AUTH = ascii('nexus-assist-v3-resume-auth');
const INFO_RESUMPTION = ascii('nexus-assist-v3-resumption');

// Epoch N >= 1 HKDF info prefixes (Section 4.2)
const INFO_RESUME_PSK_SALT = ascii('nexus-assist-v3-resume-psk-salt');
const INFO_RESUME_KC_A = ascii('nexus-assist-v3-resume-kc-pc-to-console');
const INFO_RESUME_KC_B = ascii('nexus-assist-v3-resume-kc-console-to-pc');
const INFO_RESUME_REST_C2H = ascii('nexus-assist-v3-resume-rest-c2h');
const INFO_RESUME_REST_H2C = ascii('nexus-assist-v3-resume-rest-h2c');
const INFO_RESUME_LIVE_C2H = ascii('nexus-assist-v3-resume-live-c2h');
const INFO_RESUME_LIVE_H2C = ascii('nexus-assist-v3-resume-live-h2c');

// Key confirmation HMAC prefixes (Sections 3.7 & 4.2)
const KC_B_PREFIX = ascii('nexus-assist-kc-b-v3');
const KC_A_PREFIX = ascii('nexus-assist-kc-a-v3');
const RESUME_KC_A_PREFIX = ascii('nexus-assist-resume-kc-a-v3');
const RESUME_KC_B_PREFIX = ascii('nexus-assist-resume-kc-b-v3');

const ZERO_SALT_32 = new Uint8Array(new ArrayBuffer(32));

const HMAC_256_KEY_PARAMS: HmacKeyGenParams = {
  name: 'HMAC',
  hash: 'SHA-256',
  length: 256,
};

const AES_GCM_256_KEY_PARAMS: AesKeyGenParams = {
  name: 'AES-GCM',
  length: 256,
};

export interface EpochSessionKeys {
  kcKeyA: CryptoKey;
  kcKeyB: CryptoKey;
  restC2h: CryptoKey;
  restH2c: CryptoKey;
  liveC2h: CryptoKey;
  liveH2c: CryptoKey;
  resumeAuthKey: CryptoKey;
  resumptionSecret: CryptoKey;
}

export interface ResumptionEphemeral {
  /** Fresh 32-byte X25519 ephemeral public key (E_c for console, E_s for PC). */
  readonly publicKey: Uint8Array<ArrayBuffer>;
  /**
   * Single-use resumption key derivation (Spec Section 4.2).
   * Does not modify or discard resumptionSecretPrev; caller retains it until
   * peer key confirmation succeeds.
   */
  deriveKeys(
    resumptionSecretPrev: CryptoKey,
    peerPublicKey: Uint8Array,
    rHash: Uint8Array,
  ): Promise<EpochSessionKeys>;
  /** Releases the ephemeral private key handle without deriving keys. */
  dispose(): void;
}

async function hkdfDeriveHmacKey(
  ikm: CryptoKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    ikm,
    HMAC_256_KEY_PARAMS,
    false,
    ['sign', 'verify'],
  );
}

async function hkdfDeriveAesGcmKey(
  ikm: CryptoKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    ikm,
    AES_GCM_256_KEY_PARAMS,
    false,
    ['encrypt', 'decrypt'],
  );
}

// WebCrypto deriveKey cannot output an HKDF key directly, so derive 256 bits,
// import straight into a non-extractable HKDF key, and wipe raw bytes in finally.
async function hkdfDeriveHkdfKey(
  ikm: CryptoKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    ikm,
    256,
  );
  const raw = new Uint8Array(bits);
  try {
    return await crypto.subtle.importKey(
      'raw',
      raw,
      'HKDF',
      false,
      ['deriveKey', 'deriveBits'],
    );
  } finally {
    wipeBytes(raw);
  }
}

/**
 * Derives all epoch 0 session keys from the non-extractable ISK HKDF key
 * and 32-byte T_hash (Spec Section 3.7).
 */
export async function deriveInitialSessionKeys(
  iskKey: CryptoKey,
  tHash: Uint8Array,
): Promise<EpochSessionKeys> {
  if (tHash.length !== 32) {
    throw new AssistCryptoError('INVALID_INPUT', `Expected 32-byte T_hash, got ${tHash.length}`);
  }
  const salt = copyBytes(tHash);

  const [
    kcKeyB,
    kcKeyA,
    restC2h,
    restH2c,
    liveC2h,
    liveH2c,
    resumeAuthKey,
    resumptionSecret,
  ] = await Promise.all([
    hkdfDeriveHmacKey(iskKey, salt, INFO_KC_B),
    hkdfDeriveHmacKey(iskKey, salt, INFO_KC_A),
    hkdfDeriveAesGcmKey(iskKey, salt, INFO_REST_C2H),
    hkdfDeriveAesGcmKey(iskKey, salt, INFO_REST_H2C),
    hkdfDeriveAesGcmKey(iskKey, salt, INFO_LIVE_C2H),
    hkdfDeriveAesGcmKey(iskKey, salt, INFO_LIVE_H2C),
    hkdfDeriveHmacKey(iskKey, salt, INFO_RESUME_AUTH),
    hkdfDeriveHkdfKey(iskKey, salt, INFO_RESUMPTION),
  ]);

  return {
    kcKeyA,
    kcKeyB,
    restC2h,
    restH2c,
    liveC2h,
    liveH2c,
    resumeAuthKey,
    resumptionSecret,
  };
}

/**
 * Internal helper for PSK+DH resumption key schedule (Spec Section 4.2).
 * Wipes its copies of dhShared and pskSalt in finally.
 */
export async function deriveResumptionSessionKeysFromDh(
  resumptionSecretPrev: CryptoKey,
  dhShared: Uint8Array,
  rHash: Uint8Array,
): Promise<EpochSessionKeys> {
  if (dhShared.length !== 32) {
    throw new AssistCryptoError('INVALID_INPUT', `Expected 32-byte dhShared, got ${dhShared.length}`);
  }
  if (isAllZero(dhShared)) {
    throw new AssistCryptoError('CPACE_ABORT', 'Resumption DH shared secret is all-zero');
  }
  if (rHash.length !== 32) {
    throw new AssistCryptoError('INVALID_INPUT', `Expected 32-byte R_hash, got ${rHash.length}`);
  }

  const dhCopy = copyBytes(dhShared);
  const rHashCopy = copyBytes(rHash);
  let pskSalt: Uint8Array<ArrayBuffer> | null = null;

  try {
    const pskSaltInfo = concatBytes(INFO_RESUME_PSK_SALT, rHashCopy);
    const pskSaltBits = await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: ZERO_SALT_32, info: pskSaltInfo },
      resumptionSecretPrev,
      256,
    );
    pskSalt = new Uint8Array(pskSaltBits);

    const dhKey = await crypto.subtle.importKey(
      'raw',
      dhCopy,
      'HKDF',
      false,
      ['deriveKey', 'deriveBits'],
    );
    wipeBytes(dhCopy);

    const [
      kcKeyA,
      kcKeyB,
      restC2h,
      restH2c,
      liveC2h,
      liveH2c,
      resumeAuthKey,
      resumptionSecret,
    ] = await Promise.all([
      hkdfDeriveHmacKey(dhKey, pskSalt, concatBytes(INFO_RESUME_KC_A, rHashCopy)),
      hkdfDeriveHmacKey(dhKey, pskSalt, concatBytes(INFO_RESUME_KC_B, rHashCopy)),
      hkdfDeriveAesGcmKey(dhKey, pskSalt, concatBytes(INFO_RESUME_REST_C2H, rHashCopy)),
      hkdfDeriveAesGcmKey(dhKey, pskSalt, concatBytes(INFO_RESUME_REST_H2C, rHashCopy)),
      hkdfDeriveAesGcmKey(dhKey, pskSalt, concatBytes(INFO_RESUME_LIVE_C2H, rHashCopy)),
      hkdfDeriveAesGcmKey(dhKey, pskSalt, concatBytes(INFO_RESUME_LIVE_H2C, rHashCopy)),
      hkdfDeriveHmacKey(dhKey, pskSalt, concatBytes(INFO_RESUME_AUTH, rHashCopy)),
      hkdfDeriveHkdfKey(dhKey, pskSalt, concatBytes(INFO_RESUMPTION, rHashCopy)),
    ]);

    return {
      kcKeyA,
      kcKeyB,
      restC2h,
      restH2c,
      liveC2h,
      liveH2c,
      resumeAuthKey,
      resumptionSecret,
    };
  } finally {
    wipeBytes(dhCopy);
    wipeBytes(pskSalt);
  }
}

/**
 * Generates a fresh non-extractable ephemeral X25519 keypair for a resumption
 * epoch (Spec Section 4.1 & 4.2). The private key is single-use and kept
 * private inside the returned handle.
 */
export async function startResumptionEphemeral(): Promise<ResumptionEphemeral> {
  let privateKey: CryptoKey | null = null;
  let publicKeyRaw: Uint8Array<ArrayBuffer>;
  try {
    const kp = (await crypto.subtle.generateKey(
      { name: 'X25519' },
      false,
      ['deriveBits'],
    )) as CryptoKeyPair;
    privateKey = kp.privateKey;
    const rawBuf = await crypto.subtle.exportKey('raw', kp.publicKey);
    publicKeyRaw = new Uint8Array(rawBuf);
  } catch (err) {
    privateKey = null;
    throw new AssistCryptoError('UNSUPPORTED_ENGINE', 'WebCrypto X25519 generateKey/exportKey failed', { cause: err });
  }

  let consumed = false;
  let disposed = false;

  return {
    get publicKey(): Uint8Array<ArrayBuffer> {
      return copyBytes(publicKeyRaw);
    },

    async deriveKeys(
      resumptionSecretPrev: CryptoKey,
      peerPublicKey: Uint8Array,
      rHash: Uint8Array,
    ): Promise<EpochSessionKeys> {
      if (consumed || disposed || !privateKey) {
        throw new AssistCryptoError('SESSION_CONSUMED', 'Resumption ephemeral key already used or disposed');
      }
      consumed = true;
      const key = privateKey;
      privateKey = null;

      const peerCopy = copyBytes(peerPublicKey);
      const rHashCopy = copyBytes(rHash);
      let dhShared: Uint8Array<ArrayBuffer> | null = null;
      try {
        dhShared = await x25519ScalarMultVfy(key, peerCopy);
        if (disposed) {
          throw new AssistCryptoError('SESSION_CONSUMED', 'Resumption ephemeral key disposed during deriveKeys');
        }
        const derived = await deriveResumptionSessionKeysFromDh(resumptionSecretPrev, dhShared, rHashCopy);
        if (disposed) {
          throw new AssistCryptoError('SESSION_CONSUMED', 'Resumption ephemeral key disposed during deriveKeys');
        }
        return derived;
      } finally {
        wipeBytes(dhShared);
        wipeBytes(peerCopy);
        wipeBytes(rHashCopy);
      }
    },

    dispose(): void {
      disposed = true;
      consumed = true;
      privateKey = null;
    },
  };
}

async function signKc(
  key: CryptoKey,
  prefix: Uint8Array<ArrayBuffer>,
  hash: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  if (hash.length !== 32) {
    throw new AssistCryptoError('INVALID_INPUT', `Expected 32-byte transcript hash, got ${hash.length}`);
  }
  const msg = concatBytes(prefix, hash);
  const sig = await crypto.subtle.sign('HMAC', key, msg);
  return new Uint8Array(sig);
}

async function verifyKc(
  key: CryptoKey,
  prefix: Uint8Array<ArrayBuffer>,
  hash: Uint8Array,
  tag: Uint8Array,
): Promise<boolean> {
  if (hash.length !== 32 || tag.length !== 32) {
    return false;
  }
  const tagCopy = copyBytes(tag);
  const msg = concatBytes(prefix, hash);
  return crypto.subtle.verify('HMAC', key, tagCopy, msg);
}

export function computeKeyConfirmationB(
  kcKeyB: CryptoKey,
  tHash: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  return signKc(kcKeyB, KC_B_PREFIX, tHash);
}

export function verifyKeyConfirmationB(
  kcKeyB: CryptoKey,
  tHash: Uint8Array,
  tag: Uint8Array,
): Promise<boolean> {
  return verifyKc(kcKeyB, KC_B_PREFIX, tHash, tag);
}

export function computeKeyConfirmationA(
  kcKeyA: CryptoKey,
  tHash: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  return signKc(kcKeyA, KC_A_PREFIX, tHash);
}

export function verifyKeyConfirmationA(
  kcKeyA: CryptoKey,
  tHash: Uint8Array,
  tag: Uint8Array,
): Promise<boolean> {
  return verifyKc(kcKeyA, KC_A_PREFIX, tHash, tag);
}

export function computeResumptionKeyConfirmationA(
  kcKeyAN: CryptoKey,
  rHash: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  return signKc(kcKeyAN, RESUME_KC_A_PREFIX, rHash);
}

export function verifyResumptionKeyConfirmationA(
  kcKeyAN: CryptoKey,
  rHash: Uint8Array,
  tag: Uint8Array,
): Promise<boolean> {
  return verifyKc(kcKeyAN, RESUME_KC_A_PREFIX, rHash, tag);
}

export function computeResumptionKeyConfirmationB(
  kcKeyBN: CryptoKey,
  rHash: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  return signKc(kcKeyBN, RESUME_KC_B_PREFIX, rHash);
}

export function verifyResumptionKeyConfirmationB(
  kcKeyBN: CryptoKey,
  rHash: Uint8Array,
  tag: Uint8Array,
): Promise<boolean> {
  return verifyKc(kcKeyBN, RESUME_KC_B_PREFIX, rHash, tag);
}
