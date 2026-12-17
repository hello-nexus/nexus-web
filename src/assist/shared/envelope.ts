// SignedEnvelope parser, ECDSA P-256 IEEE P1363 verifier, and strict RFC 8259
// JSON parser (Spec Section 3.3).

import { base64UrlToBytes, bytesToHex, hexToBytes, sha256 } from './encoding';

export const ENVELOPE_MAX_KID_BYTES = 64;
export const ENVELOPE_MAX_PAYLOAD_BYTES = 65000;
export const ECDSA_P256_SIG_BYTES = 64;
export const ENVELOPE_MAX_TOTAL_BYTES =
  1 + ENVELOPE_MAX_KID_BYTES + 2 + ENVELOPE_MAX_PAYLOAD_BYTES + ECDSA_P256_SIG_BYTES;
export const ENVELOPE_MAX_BASE64URL_LEN = Math.ceil((ENVELOPE_MAX_TOTAL_BYTES * 4) / 3);
export const P256_SPKI_DER_BYTES = 91;

// Canonical 27-byte ASN.1 DER prefix for an uncompressed NIST P-256 SPKI key.
const P256_SPKI_UNCOMPRESSED_PREFIX = hexToBytes(
  '3059301306072a8648ce3d020106082a8648ce3d03010703420004',
);

export interface ParsedP256PublicKey {
  publicKey: CryptoKey;
  spkiDer: Uint8Array<ArrayBuffer>;
  fpBytes: Uint8Array<ArrayBuffer>;
  fpHex: string;
}

export async function importCanonicalP256SpkiDer(
  spkiDer: Uint8Array,
): Promise<ParsedP256PublicKey> {
  if (spkiDer.length !== P256_SPKI_DER_BYTES) {
    throw new Error('invalid canonical P-256 SPKI DER length');
  }
  for (let i = 0; i < P256_SPKI_UNCOMPRESSED_PREFIX.length; i += 1) {
    if (spkiDer[i] !== P256_SPKI_UNCOMPRESSED_PREFIX[i]) {
      throw new Error('invalid canonical P-256 SPKI DER prefix');
    }
  }
  const owned = new Uint8Array(new ArrayBuffer(spkiDer.length));
  owned.set(spkiDer);

  const publicKey = await crypto.subtle.importKey(
    'spki',
    owned,
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['verify'],
  );
  const reencoded = new Uint8Array(await crypto.subtle.exportKey('spki', publicKey));
  if (reencoded.length !== owned.length) {
    throw new Error('non-canonical P-256 SPKI DER');
  }
  for (let i = 0; i < owned.length; i += 1) {
    if (reencoded[i] !== owned[i]) {
      throw new Error('non-canonical P-256 SPKI DER');
    }
  }
  const fpBytes = await sha256(owned);
  return {
    publicKey,
    spkiDer: owned,
    fpBytes,
    fpHex: bytesToHex(fpBytes),
  };
}

export async function verifyP256IeeeP1363(
  publicKey: CryptoKey,
  message: Uint8Array<ArrayBuffer>,
  signature: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  if (signature.length !== ECDSA_P256_SIG_BYTES) {
    return false;
  }
  try {
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      signature,
      message,
    );
  } catch {
    return false;
  }
}

/**
 * Strict RFC 8259 JSON parser (Spec Section 3.3 rule 3):
 * - Rejects invalid UTF-8 and UTF-8 BOM
 * - Rejects duplicate object keys at any nesting depth
 * - Rejects floats and integers outside IEEE-754 safe integer range [-2^53+1, 2^53-1]
 * - Rejects trailing non-whitespace bytes
 */
export function parseStrictJsonBytes(bytes: Uint8Array): unknown {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('invalid UTF-8 in JSON payload');
  }
  if (text.startsWith('\uFEFF')) {
    throw new Error('UTF-8 BOM not permitted in JSON payload');
  }

  let pos = 0;
  const len = text.length;

  function skipWs(): void {
    while (pos < len) {
      const ch = text.charCodeAt(pos);
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
        pos += 1;
      } else {
        break;
      }
    }
  }

  function parseString(): string {
    if (text.charCodeAt(pos) !== 0x22) {
      throw new Error('expected JSON string');
    }
    const start = pos;
    pos += 1;
    while (pos < len) {
      const ch = text.charCodeAt(pos);
      if (ch === 0x22) {
        pos += 1;
        return JSON.parse(text.slice(start, pos)) as string;
      }
      if (ch === 0x5c) {
        pos += 2;
        if (pos > len) {
          throw new Error('unterminated escape in JSON string');
        }
        continue;
      }
      if (ch < 0x20) {
        throw new Error('unescaped control character in JSON string');
      }
      pos += 1;
    }
    throw new Error('unterminated JSON string');
  }

  function parseNumber(): number {
    const start = pos;
    if (text.charCodeAt(pos) === 0x2d) {
      pos += 1;
    }
    if (pos >= len) {
      throw new Error('invalid JSON number');
    }
    if (text.charCodeAt(pos) === 0x30) {
      pos += 1;
    } else if (text.charCodeAt(pos) >= 0x31 && text.charCodeAt(pos) <= 0x39) {
      while (pos < len && text.charCodeAt(pos) >= 0x30 && text.charCodeAt(pos) <= 0x39) {
        pos += 1;
      }
    } else {
      throw new Error('invalid JSON number');
    }
    let hasFracOrExp = false;
    if (pos < len && text.charCodeAt(pos) === 0x2e) {
      hasFracOrExp = true;
      pos += 1;
      const fracStart = pos;
      while (pos < len && text.charCodeAt(pos) >= 0x30 && text.charCodeAt(pos) <= 0x39) {
        pos += 1;
      }
      if (pos === fracStart) {
        throw new Error('invalid JSON fraction');
      }
    }
    if (pos < len && (text.charCodeAt(pos) === 0x65 || text.charCodeAt(pos) === 0x45)) {
      hasFracOrExp = true;
      pos += 1;
      if (pos < len && (text.charCodeAt(pos) === 0x2b || text.charCodeAt(pos) === 0x2d)) {
        pos += 1;
      }
      const expStart = pos;
      while (pos < len && text.charCodeAt(pos) >= 0x30 && text.charCodeAt(pos) <= 0x39) {
        pos += 1;
      }
      if (pos === expStart) {
        throw new Error('invalid JSON exponent');
      }
    }
    if (hasFracOrExp) {
      throw new Error('non-integer or floating-point JSON number not permitted');
    }
    const raw = text.slice(start, pos);
    const big = BigInt(raw);
    if (big < BigInt(Number.MIN_SAFE_INTEGER) || big > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error('integer outside IEEE-754 safe integer range');
    }
    const num = Number(big);
    if (!Number.isSafeInteger(num)) {
      throw new Error('integer outside IEEE-754 safe integer range');
    }
    return num;
  }

  function parseArray(depth: number): unknown[] {
    if (depth > 32) {
      throw new Error('JSON nesting depth exceeded');
    }
    pos += 1;
    skipWs();
    const out: unknown[] = [];
    if (pos < len && text.charCodeAt(pos) === 0x5d) {
      pos += 1;
      return out;
    }
    while (true) {
      out.push(parseValue(depth + 1));
      skipWs();
      if (pos >= len) {
        throw new Error('unterminated JSON array');
      }
      const ch = text.charCodeAt(pos);
      if (ch === 0x5d) {
        pos += 1;
        return out;
      }
      if (ch !== 0x2c) {
        throw new Error('expected comma or closing bracket in JSON array');
      }
      pos += 1;
      skipWs();
    }
  }

  function parseObject(depth: number): Record<string, unknown> {
    if (depth > 32) {
      throw new Error('JSON nesting depth exceeded');
    }
    pos += 1;
    skipWs();
    const out = Object.create(null) as Record<string, unknown>;
    const seen = new Set<string>();
    if (pos < len && text.charCodeAt(pos) === 0x7d) {
      pos += 1;
      return out;
    }
    while (true) {
      if (pos >= len || text.charCodeAt(pos) !== 0x22) {
        throw new Error('expected JSON object key');
      }
      const key = parseString();
      if (seen.has(key)) {
        throw new Error(`duplicate JSON key: ${key}`);
      }
      seen.add(key);
      skipWs();
      if (pos >= len || text.charCodeAt(pos) !== 0x3a) {
        throw new Error('expected colon after JSON object key');
      }
      pos += 1;
      skipWs();
      const val = parseValue(depth + 1);
      Object.defineProperty(out, key, {
        value: val,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      skipWs();
      if (pos >= len) {
        throw new Error('unterminated JSON object');
      }
      const ch = text.charCodeAt(pos);
      if (ch === 0x7d) {
        pos += 1;
        return out;
      }
      if (ch !== 0x2c) {
        throw new Error('expected comma or closing brace in JSON object');
      }
      pos += 1;
      skipWs();
    }
  }

  function parseValue(depth: number): unknown {
    skipWs();
    if (pos >= len) {
      throw new Error('unexpected end of JSON');
    }
    const ch = text.charCodeAt(pos);
    if (ch === 0x7b) return parseObject(depth);
    if (ch === 0x5b) return parseArray(depth);
    if (ch === 0x22) return parseString();
    if (ch === 0x74 && text.startsWith('true', pos)) {
      pos += 4;
      return true;
    }
    if (ch === 0x66 && text.startsWith('false', pos)) {
      pos += 5;
      return false;
    }
    if (ch === 0x6e && text.startsWith('null', pos)) {
      pos += 4;
      return null;
    }
    if (ch === 0x2d || (ch >= 0x30 && ch <= 0x39)) {
      return parseNumber();
    }
    throw new Error('unexpected token in JSON');
  }

  const result = parseValue(0);
  skipWs();
  if (pos !== len) {
    throw new Error('trailing data in JSON payload');
  }
  return result;
}

export interface ParsedEnvelope {
  envelopeBytes: Uint8Array<ArrayBuffer>;
  payload: Record<string, unknown>;
}

/**
 * Parses a base64url SignedEnvelope (`lv8(kid) || lv16(payload) || sig(64)`) received from nexus-api
 * over HTTPS. The signature is not checked here: the PC and the relay verify it.
 */
export function parseEnvelope(envelope: string): ParsedEnvelope {
  if (envelope.length > ENVELOPE_MAX_BASE64URL_LEN) {
    throw new Error(`SignedEnvelope exceeds max size (${ENVELOPE_MAX_TOTAL_BYTES} bytes)`);
  }
  const raw = base64UrlToBytes(envelope, 'SignedEnvelope');
  if (raw.length < 1 + 1 + 2 + 1 + ECDSA_P256_SIG_BYTES) {
    throw new Error('SignedEnvelope truncated');
  }
  const kidLen = raw[0];
  if (kidLen < 1 || kidLen > ENVELOPE_MAX_KID_BYTES) {
    throw new Error(`SignedEnvelope kid length out of range: ${kidLen}`);
  }
  const payloadStart = 1 + kidLen + 2;
  if (raw.length < payloadStart + ECDSA_P256_SIG_BYTES) {
    throw new Error('SignedEnvelope truncated before payload length');
  }
  const payloadLen = (raw[payloadStart - 2] << 8) | raw[payloadStart - 1];
  if (payloadLen < 1 || payloadLen > ENVELOPE_MAX_PAYLOAD_BYTES) {
    throw new Error(`SignedEnvelope payload length out of range: ${payloadLen}`);
  }
  const payloadEnd = payloadStart + payloadLen;
  if (raw.length !== payloadEnd + ECDSA_P256_SIG_BYTES) {
    throw new Error('SignedEnvelope length mismatch or trailing bytes');
  }

  const payload = parseStrictJsonBytes(raw.subarray(payloadStart, payloadEnd));
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('SignedEnvelope payload must be a JSON object');
  }
  return { envelopeBytes: raw, payload: payload as Record<string, unknown> };
}

export function requireSafeInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`field "${field}" must be a safe integer`);
  }
  return value;
}

export function requireNonEmptyString(value: unknown, field: string, maxLen?: number): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`field "${field}" must be a non-empty string`);
  }
  if (maxLen !== undefined && value.length > maxLen) {
    throw new Error(`field "${field}" exceeds max length ${maxLen}`);
  }
  return value;
}
