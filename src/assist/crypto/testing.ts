// Internal test-only helpers for deterministic KATs and boundary testing.
// NEVER re-export this module from src/assist/crypto/index.ts.

import { calculateGeneratorBytes, x25519ScalarMultVfy } from './cpace.ts';
import { elligator2Curve25519Bytes } from './elligator2.ts';
import {
  DSI_SID_OUTPUT,
  DSI_X25519_ISK,
  concatBytes,
  copyBytes,
  generatorString,
  lvCat,
  oCat,
  prependLen,
  sha512,
  transcriptIr,
  transcriptOc,
  wipeBytes,
} from './encoding.ts';
import { AssistCryptoError } from './errors.ts';
import { deriveResumptionSessionKeysFromDh } from './keySchedule.ts';

// RFC 8410 PKCS#8 header for X25519 private key (16 bytes + 32-byte raw scalar)
const PKCS8_X25519_PREFIX = new Uint8Array([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06,
  0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20,
]);

export async function importX25519PrivateKeyForTest(rawScalar: Uint8Array): Promise<CryptoKey> {
  if (rawScalar.length !== 32) {
    throw new AssistCryptoError('INVALID_INPUT', `Expected 32-byte scalar, got ${rawScalar.length}`);
  }
  const pkcs8 = new Uint8Array(new ArrayBuffer(48));
  pkcs8.set(PKCS8_X25519_PREFIX, 0);
  pkcs8.set(rawScalar, 16);
  try {
    return await crypto.subtle.importKey(
      'pkcs8',
      pkcs8,
      { name: 'X25519' },
      false,
      ['deriveBits'],
    );
  } finally {
    wipeBytes(pkcs8);
  }
}

export interface DeterministicCPaceParams {
  role: 'initiator' | 'responder';
  prs: Uint8Array;
  ci: Uint8Array;
  sid: Uint8Array;
  ad: Uint8Array;
  scalar: Uint8Array;
  mode?: 'ir' | 'oc';
}

export interface DeterministicCPaceSession {
  g: Uint8Array<ArrayBuffer>;
  publicShare: Uint8Array<ArrayBuffer>;
  finish(peerPublicShare: Uint8Array, peerAd: Uint8Array): Promise<{
    K: Uint8Array<ArrayBuffer>;
    ISK: Uint8Array<ArrayBuffer>;
    iskKey: CryptoKey;
  }>;
}

export async function startDeterministicCPaceForTest(
  params: DeterministicCPaceParams,
): Promise<DeterministicCPaceSession> {
  const mode = params.mode ?? 'ir';
  const prsCopy = copyBytes(params.prs);
  const ciCopy = copyBytes(params.ci);
  const sidCopy = copyBytes(params.sid);
  const adCopy = copyBytes(params.ad);
  const g = await calculateGeneratorBytes(prsCopy, ciCopy, sidCopy);
  const privKey = await importX25519PrivateKeyForTest(params.scalar);
  const publicShare = await x25519ScalarMultVfy(privKey, g);

  return {
    g,
    publicShare,
    async finish(peerPublicShare: Uint8Array, peerAd: Uint8Array) {
      const K = await x25519ScalarMultVfy(privKey, peerPublicShare);
      const ya = params.role === 'initiator' ? publicShare : peerPublicShare;
      const adA = params.role === 'initiator' ? adCopy : peerAd;
      const yb = params.role === 'initiator' ? peerPublicShare : publicShare;
      const adB = params.role === 'initiator' ? peerAd : adCopy;
      const tr = mode === 'ir' ? transcriptIr(ya, adA, yb, adB) : transcriptOc(ya, adA, yb, adB);
      const preimage = concatBytes(lvCat(DSI_X25519_ISK, sidCopy, K), tr);
      const ISK = await sha512(preimage);
      wipeBytes(preimage);
      const iskKey = await crypto.subtle.importKey('raw', ISK, 'HKDF', false, ['deriveKey', 'deriveBits']);
      return { K, ISK, iskKey };
    },
  };
}

export async function computeSidOutputForTest(
  ya: Uint8Array,
  adA: Uint8Array,
  yb: Uint8Array,
  adB: Uint8Array,
  mode: 'ir' | 'oc' = 'ir',
): Promise<Uint8Array<ArrayBuffer>> {
  const tr = mode === 'ir' ? transcriptIr(ya, adA, yb, adB) : transcriptOc(ya, adA, yb, adB);
  return sha512(concatBytes(DSI_SID_OUTPUT, tr));
}

export {
  calculateGeneratorBytes,
  deriveResumptionSessionKeysFromDh,
  elligator2Curve25519Bytes,
  generatorString,
  lvCat,
  oCat,
  prependLen,
  transcriptIr,
  transcriptOc,
};
