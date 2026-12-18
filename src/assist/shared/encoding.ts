// Shared binary, base64url, and canonical-format helpers for Remote Assist.
// Never imports relayHttp.ts, relayChannel.ts, or relayCrypto.ts.

import { ascii, bytesToHex, concatBytes, hexToBytes, lv16, sha256, utf8 } from '../crypto/encoding';

export { ascii, bytesToHex, concatBytes, hexToBytes, lv16, sha256, utf8 };

const BASE64URL_STRICT_RE = /^[A-Za-z0-9_-]+$/;
const HEX_64_LOWER_RE = /^[0-9a-f]{64}$/;
const HEX_40_LOWER_RE = /^[0-9a-f]{40}$/;
const UUID_CANONICAL_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOCATOR_4_RE = /^[0-9]{4}$/;
const SECRET_6_RE = /^[0-9]{6}$/;

export function u8(value: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new Error(`u8 out of range: ${value}`);
  }
  const out = new Uint8Array(new ArrayBuffer(1));
  out[0] = value;
  return out;
}

const U64_MIN = BigInt(0);
const U64_MAX = BigInt('0xffffffffffffffff');

export function u64Be(value: number | bigint): Uint8Array<ArrayBuffer> {
  const big = typeof value === 'bigint' ? value : BigInt(value);
  if (big < U64_MIN || big > U64_MAX) {
    throw new Error(`u64_be out of range: ${String(value)}`);
  }
  const out = new Uint8Array(new ArrayBuffer(8));
  const view = new DataView(out.buffer);
  view.setBigUint64(0, big, false);
  return out;
}

export function lv8(data: Uint8Array): Uint8Array<ArrayBuffer> {
  if (data.length > 0xff) {
    throw new Error(`lv8 length out of range: ${data.length}`);
  }
  const out = new Uint8Array(new ArrayBuffer(1 + data.length));
  out[0] = data.length;
  out.set(data, 1);
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(raw: string, label = 'base64url'): Uint8Array<ArrayBuffer> {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    !BASE64URL_STRICT_RE.test(raw) ||
    raw.length % 4 === 1
  ) {
    throw new Error(`invalid ${label} encoding`);
  }
  const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (raw.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  if (bytesToBase64Url(out) !== raw) {
    throw new Error(`non-canonical ${label} encoding`);
  }
  return out;
}

export function isCanonicalHex64(value: unknown): value is string {
  return typeof value === 'string' && HEX_64_LOWER_RE.test(value);
}

export function isCanonicalHex40(value: unknown): value is string {
  return typeof value === 'string' && HEX_40_LOWER_RE.test(value);
}

export function isCanonicalUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_CANONICAL_RE.test(value);
}

export function isLocator4(value: unknown): value is string {
  return typeof value === 'string' && LOCATOR_4_RE.test(value);
}

export function isSecret6(value: unknown): value is string {
  return typeof value === 'string' && SECRET_6_RE.test(value);
}

/**
 * Strips Unicode control characters (Cc, Cf including bidi controls) and trims
 * display text to maxLen characters per Spec Sections 3.4 and 7.4.
 */
export function sanitizeDisplayText(raw: string, maxLen = 64): string {
  return raw.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, maxLen);
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const owned = new Uint8Array(new ArrayBuffer(bytes.length));
  owned.set(bytes);
  const digest = await sha256(owned);
  return bytesToHex(digest);
}
