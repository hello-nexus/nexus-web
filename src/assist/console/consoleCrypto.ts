// Per-session non-extractable ECDSA P-256 console signing key (K_con) and
// exact Spec Sections 3.4 and 5.1 Proof-of-Possession preimage builders.
// Never imports relayHttp.ts, relayChannel.ts, or relayCrypto.ts.

import {
  ascii,
  bytesToBase64Url,
  concatBytes,
  lv16,
  u64Be,
  utf8,
} from '../shared/encoding';
import {
  ECDSA_P256_SIG_BYTES,
  importCanonicalP256SpkiDer,
} from '../shared/envelope';

export const CONSOLE_POP_DOMAINS = {
  claimBind: 'nexus-assist-claim-bind-v3',
  bindPoll: 'nexus-assist-bind-poll-v3',
  claimRedeem: 'nexus-assist-claim-redeem-v3',
  leaseRenew: 'nexus-assist-lease-renew-v3',
  consoleEnd: 'nexus-assist-console-end-v3',
} as const;

export interface ConsoleKeyHandle {
  /** Non-extractable ECDSA P-256 public key. */
  readonly publicKey: CryptoKey;
  /** Canonical 91-byte uncompressed P-256 SPKI DER bytes. */
  readonly spkiDer: Uint8Array<ArrayBuffer>;
  /** Base64url encoding of canonical 91-byte SPKI DER. */
  readonly spkiDerBase64Url: string;
  /** Raw 32-byte SHA-256(spkiDer). */
  readonly fpBytes: Uint8Array<ArrayBuffer>;
  /** 64-character lowercase hex SHA-256(spkiDer). */
  readonly fpHex: string;
  /** Signs a message with K_con_priv, returning 64-byte IEEE P1363 signature. */
  sign(message: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>;
  /** Signs a message with K_con_priv, returning canonical base64url signature. */
  signBase64Url(message: Uint8Array<ArrayBuffer>): Promise<string>;
  /** Drops the closed-over private key reference; subsequent sign() calls reject. */
  dispose(): void;
  /** True after dispose() has been called. */
  readonly isDisposed: boolean;
  /** Verifies that K_con_priv is non-extractable (false). */
  readonly isPrivateKeyExtractable: boolean;
}

/**
 * Generates a fresh, per-session, non-extractable ECDSA P-256 signing keypair
 * (K_con_priv, K_con_pub) in tab memory only (Spec Section 3.4 step 1).
 * The private key is kept encapsulated inside the closure.
 */
export async function generateConsoleKey(): Promise<ConsoleKeyHandle> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify'],
  );
  if (keyPair.privateKey.extractable) {
    throw new Error('K_con_priv MUST be non-extractable');
  }
  const spkiRaw = new Uint8Array(await crypto.subtle.exportKey('spki', keyPair.publicKey));
  const parsed = await importCanonicalP256SpkiDer(spkiRaw);
  let privateKey: CryptoKey | null = keyPair.privateKey;
  const extractable = keyPair.privateKey.extractable;
  const spkiDerBase64Url = bytesToBase64Url(parsed.spkiDer);

  const sign = async (message: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> => {
    const key = privateKey;
    if (!key) {
      throw new Error('ConsoleKeyHandle has been disposed');
    }
    const sigBuf = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      message,
    );
    const sig = new Uint8Array(sigBuf);
    if (sig.length !== ECDSA_P256_SIG_BYTES) {
      throw new Error(`Unexpected ECDSA P-256 signature length: ${sig.length}`);
    }
    return sig;
  };

  return {
    publicKey: keyPair.publicKey,
    spkiDer: parsed.spkiDer,
    spkiDerBase64Url,
    fpBytes: parsed.fpBytes,
    fpHex: parsed.fpHex,
    isPrivateKeyExtractable: extractable,
    get isDisposed(): boolean {
      return privateKey === null;
    },
    dispose(): void {
      privateKey = null;
    },
    sign,
    async signBase64Url(message: Uint8Array<ArrayBuffer>): Promise<string> {
      return bytesToBase64Url(await sign(message));
    },
  };
}

/** Spec Section 3.4 step 1: console bind PoP preimage. */
export function buildConsoleBindSigMessage(input: {
  claimBindNonce: Uint8Array;
  consoleKeyFpBytes: Uint8Array;
}): Uint8Array<ArrayBuffer> {
  if (input.claimBindNonce.length !== 32 || input.consoleKeyFpBytes.length !== 32) {
    throw new Error('claimBindNonce and consoleKeyFpBytes must be 32 bytes');
  }
  return concatBytes(
    ascii(CONSOLE_POP_DOMAINS.claimBind),
    input.claimBindNonce,
    input.consoleKeyFpBytes,
  );
}

/** Spec Section 3.4 step 3: console bind poll PoP preimage. */
export function buildBindPollSigMessage(input: {
  bindId: string;
  pollChallenge: Uint8Array;
  consoleKeyFpBytes: Uint8Array;
}): Uint8Array<ArrayBuffer> {
  if (input.pollChallenge.length !== 32 || input.consoleKeyFpBytes.length !== 32) {
    throw new Error('pollChallenge and consoleKeyFpBytes must be 32 bytes');
  }
  return concatBytes(
    ascii(CONSOLE_POP_DOMAINS.bindPoll),
    lv16(utf8(input.bindId)),
    input.pollChallenge,
    input.consoleKeyFpBytes,
  );
}

/** Spec Section 3.4 step 3: console claim redeem PoP preimage. */
export function buildClaimRedeemSigMessage(input: {
  bindId: string;
  claimRedeemCode: string;
  redeemChallenge: Uint8Array;
  consoleKeyFpBytes: Uint8Array;
}): Uint8Array<ArrayBuffer> {
  if (input.redeemChallenge.length !== 32 || input.consoleKeyFpBytes.length !== 32) {
    throw new Error('redeemChallenge and consoleKeyFpBytes must be 32 bytes');
  }
  return concatBytes(
    ascii(CONSOLE_POP_DOMAINS.claimRedeem),
    lv16(utf8(input.bindId)),
    lv16(utf8(input.claimRedeemCode)),
    input.redeemChallenge,
    input.consoleKeyFpBytes,
  );
}

/** Spec Section 5.1 (line ~779): K_con-signed lease renewal preimage. */
export function buildLeaseRenewSigMessage(input: {
  sessionId: string;
  nextSeq: number | bigint;
  renewChallenge: Uint8Array;
}): Uint8Array<ArrayBuffer> {
  if (input.renewChallenge.length !== 32) {
    throw new Error('renewChallenge must be 32 bytes');
  }
  return concatBytes(
    ascii(CONSOLE_POP_DOMAINS.leaseRenew),
    lv16(ascii('POST')),
    lv16(utf8(`/assist/sessions/${input.sessionId}/lease/renew`)),
    lv16(utf8(input.sessionId)),
    u64Be(input.nextSeq),
    input.renewChallenge,
  );
}

/** Spec Section 5.1 (line ~761): K_con-signed console end preimage. */
export function buildConsoleEndSigMessage(input: {
  sessionId: string;
  consoleKeyFpBytes: Uint8Array;
  endReason: 'rep_end' | 'console_error';
  endChallenge: Uint8Array;
}): Uint8Array<ArrayBuffer> {
  if (input.consoleKeyFpBytes.length !== 32 || input.endChallenge.length !== 32) {
    throw new Error('consoleKeyFpBytes and endChallenge must be 32 bytes');
  }
  return concatBytes(
    ascii(CONSOLE_POP_DOMAINS.consoleEnd),
    lv16(ascii('POST')),
    lv16(utf8(`/assist/sessions/${input.sessionId}/end/console`)),
    lv16(utf8(input.sessionId)),
    input.consoleKeyFpBytes,
    lv16(utf8(input.endReason)),
    input.endChallenge,
  );
}
