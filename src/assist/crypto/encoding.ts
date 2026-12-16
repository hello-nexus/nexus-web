// Binary encoding primitives and CPace transcript/framing helpers.
// Spec: Nexus Assist Handshake & Lease Spec v3 (Section 0.1) and
// draft-irtf-cfrg-cpace-21 (Sections 6.3, 7.2, 8.1, Appendix A.1-A.3).

import { AssistCryptoError } from './errors.ts';

export const ASSIST_PROTOCOL_VERSION = 0x0003;
export const CPACE_DRAFT_VERSION = 'draft-irtf-cfrg-cpace-21';
export const SHA512_BLOCK_BYTES = 128;

const textEncoder = new TextEncoder();

export const DSI_X25519 = ascii('CPace255');
export const DSI_X25519_ISK = ascii('CPace255_ISK');
export const DSI_SID_OUTPUT = ascii('CPaceSidOutput');

export const AssistLeg = {
  REST: 0x01,
  LIVE: 0x02,
} as const;

export type AssistLeg = (typeof AssistLeg)[keyof typeof AssistLeg];

export const AssistDir = {
  HOST_TO_CLIENT: 0x01,
  CLIENT_TO_HOST: 0x02,
} as const;

export type AssistDir = (typeof AssistDir)[keyof typeof AssistDir];

export function copyBytes(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(data.length));
  out.set(data);
  return out;
}

export function wipeBytes(data: Uint8Array | null | undefined): void {
  if (data) {
    data.fill(0);
  }
}

export function concatBytes(...arrays: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export function u8(value: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new AssistCryptoError('INVALID_INPUT', `u8 out of range: ${value}`);
  }
  const out = new Uint8Array(new ArrayBuffer(1));
  out[0] = value;
  return out;
}

export function u16be(value: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new AssistCryptoError('INVALID_INPUT', `u16_be out of range: ${value}`);
  }
  const out = new Uint8Array(new ArrayBuffer(2));
  out[0] = (value >>> 8) & 0xff;
  out[1] = value & 0xff;
  return out;
}

export function u32be(value: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new AssistCryptoError('INVALID_INPUT', `u32_be out of range: ${value}`);
  }
  const out = new Uint8Array(new ArrayBuffer(4));
  out[0] = (value >>> 24) & 0xff;
  out[1] = (value >>> 16) & 0xff;
  out[2] = (value >>> 8) & 0xff;
  out[3] = value & 0xff;
  return out;
}

const U64_ZERO = BigInt(0);
const U64_MAX = BigInt('0xffffffffffffffff');
const U64_BYTE_MASK = BigInt(0xff);
const U64_SHIFT_8 = BigInt(8);

export function u64be(value: number | bigint): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(8));
  if (typeof value === 'bigint') {
    if (value < U64_ZERO || value > U64_MAX) {
      throw new AssistCryptoError('INVALID_INPUT', 'u64_be bigint out of range');
    }
    let v = value;
    for (let i = 7; i >= 0; i--) {
      out[i] = Number(v & U64_BYTE_MASK);
      v >>= U64_SHIFT_8;
    }
    return out;
  }
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AssistCryptoError('INVALID_INPUT', `u64_be number out of range: ${value}`);
  }
  const hi = Math.floor(value / 0x1_0000_0000);
  const lo = value >>> 0;
  out[0] = (hi >>> 24) & 0xff;
  out[1] = (hi >>> 16) & 0xff;
  out[2] = (hi >>> 8) & 0xff;
  out[3] = hi & 0xff;
  out[4] = (lo >>> 24) & 0xff;
  out[5] = (lo >>> 16) & 0xff;
  out[6] = (lo >>> 8) & 0xff;
  out[7] = lo & 0xff;
  return out;
}

export function lv8(data: Uint8Array): Uint8Array<ArrayBuffer> {
  if (data.length > 0xff) {
    throw new AssistCryptoError('INVALID_INPUT', `lv8 length exceeds 255: ${data.length}`);
  }
  const out = new Uint8Array(new ArrayBuffer(1 + data.length));
  out[0] = data.length;
  out.set(data, 1);
  return out;
}

export function lv16(data: Uint8Array): Uint8Array<ArrayBuffer> {
  if (data.length > 0xffff) {
    throw new AssistCryptoError('INVALID_INPUT', `lv16 length exceeds 65535: ${data.length}`);
  }
  const out = new Uint8Array(new ArrayBuffer(2 + data.length));
  out[0] = (data.length >>> 8) & 0xff;
  out[1] = data.length & 0xff;
  out.set(data, 2);
  return out;
}

export function ascii(s: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code > 0x7f) {
      throw new AssistCryptoError('INVALID_INPUT', 'Non-ASCII character in ascii() input');
    }
    out[i] = code;
  }
  return out;
}

export function utf8(s: string): Uint8Array<ArrayBuffer> {
  if (s.includes('\0')) {
    throw new AssistCryptoError('INVALID_INPUT', 'NUL byte not allowed in utf8() input');
  }
  const encoded = textEncoder.encode(s);
  return copyBytes(encoded);
}

export function isAllZero(bytes: Uint8Array): boolean {
  let diff = 0;
  for (let i = 0; i < bytes.length; i++) {
    diff |= bytes[i];
  }
  return diff === 0;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new AssistCryptoError('INVALID_INPUT', 'Invalid hex string');
  }
  const out = new Uint8Array(new ArrayBuffer(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, '0');
  }
  return s;
}

// Unsigned LEB128 length encoding per draft-irtf-cfrg-cpace-21 Appendix A.1.
export function leb128ByteLength(len: number): number {
  if (!Number.isInteger(len) || len < 0) {
    throw new AssistCryptoError('INVALID_INPUT', `Invalid LEB128 length: ${len}`);
  }
  let count = 1;
  let v = len;
  while (v >= 128) {
    v >>>= 7;
    count++;
  }
  return count;
}

function writeLeb128(target: Uint8Array, offset: number, len: number): number {
  let v = len;
  let pos = offset;
  while (v >= 128) {
    target[pos++] = (v & 0x7f) | 0x80;
    v >>>= 7;
  }
  target[pos++] = v & 0x7f;
  return pos;
}

export function prependLen(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const prefixLen = leb128ByteLength(data.length);
  const out = new Uint8Array(new ArrayBuffer(prefixLen + data.length));
  const pos = writeLeb128(out, 0, data.length);
  out.set(data, pos);
  return out;
}

// Allocates a single owned buffer for lv_cat(args...) so callers can wipe one buffer.
export function lvCat(...args: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const a of args) {
    total += leb128ByteLength(a.length) + a.length;
  }
  const out = new Uint8Array(new ArrayBuffer(total));
  let pos = 0;
  for (const a of args) {
    pos = writeLeb128(out, pos, a.length);
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}

function lexicographicallyLarger(a: Uint8Array, b: Uint8Array): boolean {
  const minLen = Math.min(a.length, b.length);
  for (let i = 0; i < minLen; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return a.length > b.length;
}

const OC_PREFIX = new Uint8Array([0x6f, 0x63]); // "oc"

export function oCat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  return lexicographicallyLarger(a, b)
    ? concatBytes(OC_PREFIX, a, b)
    : concatBytes(OC_PREFIX, b, a);
}

export function transcriptIr(
  ya: Uint8Array,
  adA: Uint8Array,
  yb: Uint8Array,
  adB: Uint8Array,
): Uint8Array<ArrayBuffer> {
  return lvCat(ya, adA, yb, adB);
}

export function transcriptOc(
  ya: Uint8Array,
  adA: Uint8Array,
  yb: Uint8Array,
  adB: Uint8Array,
): Uint8Array<ArrayBuffer> {
  return oCat(lvCat(ya, adA), lvCat(yb, adB));
}

// Single-allocation generator_string per draft-irtf-cfrg-cpace-21 Section 6.3.
// Caller is responsible for wiping the returned buffer in a finally block.
export function generatorString(
  dsi: Uint8Array,
  prs: Uint8Array,
  ci: Uint8Array,
  sid: Uint8Array,
  sInBytes: number = SHA512_BLOCK_BYTES,
): Uint8Array<ArrayBuffer> {
  const dsiPrefixedLen = leb128ByteLength(dsi.length) + dsi.length;
  const prsPrefixedLen = leb128ByteLength(prs.length) + prs.length;
  const lenZpad = Math.max(0, sInBytes - 1 - prsPrefixedLen - dsiPrefixedLen);

  const total =
    dsiPrefixedLen +
    prsPrefixedLen +
    leb128ByteLength(lenZpad) +
    lenZpad +
    leb128ByteLength(ci.length) +
    ci.length +
    leb128ByteLength(sid.length) +
    sid.length;

  const out = new Uint8Array(new ArrayBuffer(total));
  let pos = 0;
  pos = writeLeb128(out, pos, dsi.length);
  out.set(dsi, pos);
  pos += dsi.length;

  pos = writeLeb128(out, pos, prs.length);
  out.set(prs, pos);
  pos += prs.length;

  pos = writeLeb128(out, pos, lenZpad);
  // Zero padding is already 0 in newly allocated Uint8Array.
  pos += lenZpad;

  pos = writeLeb128(out, pos, ci.length);
  out.set(ci, pos);
  pos += ci.length;

  pos = writeLeb128(out, pos, sid.length);
  out.set(sid, pos);
  return out;
}

// Single-allocation ISK hash preimage for IR mode:
// lv_cat(DSI_X25519_ISK, sid, K) || lv_cat(Ya, ADa, Yb, ADb)
// Caller is responsible for wiping the returned buffer in a finally block.
export function buildIskPreimageIr(
  sid: Uint8Array,
  k: Uint8Array,
  ya: Uint8Array,
  adA: Uint8Array,
  yb: Uint8Array,
  adB: Uint8Array,
): Uint8Array<ArrayBuffer> {
  return lvCat(DSI_X25519_ISK, sid, k, ya, adA, yb, adB);
}

export async function sha256(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(buf);
}

export async function sha512(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await crypto.subtle.digest('SHA-512', data);
  return new Uint8Array(buf);
}
