// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  ascii,
  bytesToHex,
  constantTimeEqual,
  hexToBytes,
  isAllZero,
  lv16,
  lv8,
  u16be,
  u32be,
  u64be,
  u8,
  utf8,
} from './encoding.ts';
import { elligator2Curve25519Bytes, generatorString, prependLen } from './testing.ts';

// Independent BigInt reference for RFC 9380 Section 6.7.1 / draft-21 Appendix A.5.
const P = (1n << 255n) - 19n;
const A = 486662n;
const Z = 2n;

function modP(a: bigint): bigint {
  const r = a % P;
  return r >= 0n ? r : r + P;
}

function modPow(base: bigint, exp: bigint): bigint {
  let result = 1n;
  let b = modP(base);
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) result = (result * b) % P;
    b = (b * b) % P;
    e >>= 1n;
  }
  return result;
}

function refElligator2(bytes: Uint8Array): Uint8Array {
  let r = 0n;
  for (let i = 0; i < 32; i++) {
    const b = i === 31 ? bytes[i] & 0x7f : bytes[i];
    r |= BigInt(b) << BigInt(8 * i);
  }
  const rMod = modP(r);
  const denom = modP(1n + Z * modP(rMod * rMod));
  const invDenom = modPow(denom, P - 2n);
  const v = modP(-A * invDenom);
  const v2 = modP(v * v);
  const gx = modP(modP(v2 * v) + modP(A * v2) + v);
  const eps = modPow(gx, (P - 1n) >> 1n);
  const x = eps === 1n ? v : modP(-v - A);
  const out = new Uint8Array(32);
  let cur = x;
  for (let i = 0; i < 32; i++) {
    out[i] = Number(cur & 0xffn);
    cur >>= 8n;
  }
  return out;
}

function bigintToLe32(v: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let cur = v;
  for (let i = 0; i < 32; i++) {
    out[i] = Number(cur & 0xffn);
    cur >>= 8n;
  }
  return out;
}

describe('elligator2Curve25519Bytes (fixed-limb)', () => {
  it('matches BigInt reference on all boundary inputs', () => {
    const boundaries: Array<{ label: string; value: bigint }> = [
      { label: '0', value: 0n },
      { label: '1', value: 1n },
      { label: '2', value: 2n },
      { label: 'p - 2', value: P - 2n },
      { label: 'p - 1', value: P - 1n },
      { label: 'p', value: P },
      { label: 'p + 1', value: P + 1n },
      { label: 'p + 9', value: P + 9n },
      { label: '2^255 - 1', value: (1n << 255n) - 1n },
      { label: '2^255 (high bit only)', value: 1n << 255n },
      { label: '2^256 - 1', value: (1n << 256n) - 1n },
    ];

    for (const { label, value } of boundaries) {
      const input = bigintToLe32(value);
      const actual = elligator2Curve25519Bytes(input);
      const expected = refElligator2(input);
      expect(bytesToHex(actual), `boundary ${label}`).toBe(bytesToHex(expected));
      // Output must be canonical (< p) with bit 255 cleared
      expect(actual[31] & 0x80).toBe(0);
    }
  });

  it('ignores bit 255 consistently with RFC 7748 decodeUCoordinate', () => {
    const base = hexToBytes('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcd0f');
    const withHighBit = new Uint8Array(base);
    withHighBit[31] |= 0x80;
    expect(bytesToHex(elligator2Curve25519Bytes(withHighBit))).toBe(
      bytesToHex(elligator2Curve25519Bytes(base)),
    );
  });

  it('matches BigInt reference across 500 random inputs', () => {
    const buf = new Uint8Array(32);
    for (let i = 0; i < 500; i++) {
      crypto.getRandomValues(buf);
      const actual = elligator2Curve25519Bytes(buf);
      const expected = refElligator2(buf);
      expect(bytesToHex(actual), `random iter ${i}`).toBe(bytesToHex(expected));
    }
  });

  it('rejects non-32-byte inputs', () => {
    expect(() => elligator2Curve25519Bytes(new Uint8Array(31))).toThrow();
    expect(() => elligator2Curve25519Bytes(new Uint8Array(33))).toThrow();
  });
});

describe('encoding and generatorString boundaries', () => {
  it('handles PRS length boundaries (0, 6, 116, 117, 118, 128, 129) including lenZpad == 0 and 2-byte LEB128', () => {
    const dsi = ascii('CPace255'); // prependLen length = 9
    const ci = ascii('ci');
    const sid = ascii('sid');

    const cases: Array<{ prsLen: number; expectedZpad: number; expectedLebLen: number }> = [
      { prsLen: 0, expectedZpad: 117, expectedLebLen: 1 }, // 128 - 1 - 1 - 9 = 117
      { prsLen: 6, expectedZpad: 111, expectedLebLen: 1 }, // 128 - 1 - 7 - 9 = 111
      { prsLen: 116, expectedZpad: 1, expectedLebLen: 1 }, // 128 - 1 - 117 - 9 = 1
      { prsLen: 117, expectedZpad: 0, expectedLebLen: 1 }, // 128 - 1 - 118 - 9 = 0
      { prsLen: 118, expectedZpad: 0, expectedLebLen: 1 }, // max(0, -1) = 0
      { prsLen: 128, expectedZpad: 0, expectedLebLen: 2 }, // 2-byte LEB128 [0x80, 0x01]
      { prsLen: 129, expectedZpad: 0, expectedLebLen: 2 }, // 2-byte LEB128 [0x81, 0x01]
    ];

    for (const { prsLen, expectedZpad, expectedLebLen } of cases) {
      const prs = new Uint8Array(prsLen).fill(0x31);
      const gen = generatorString(dsi, prs, ci, sid, 128);
      // Verify prefix lengths match exact LEB128 + zpad layout
      const expectedTotal =
        (1 + dsi.length) +
        (expectedLebLen + prsLen) +
        (1 + expectedZpad) +
        (1 + ci.length) +
        (1 + sid.length);
      expect(gen.length, `prsLen=${prsLen}`).toBe(expectedTotal);

      const prsPrefixed = prependLen(prs);
      expect(prsPrefixed.length).toBe(expectedLebLen + prsLen);
      if (prsLen === 128) {
        expect(prsPrefixed[0]).toBe(0x80);
        expect(prsPrefixed[1]).toBe(0x01);
      }
      if (prsLen === 129) {
        expect(prsPrefixed[0]).toBe(0x81);
        expect(prsPrefixed[1]).toBe(0x01);
      }
    }
  });

  it('encodes integers, length-prefixed buffers, ascii, and utf8 strictly', () => {
    expect(bytesToHex(u8(0xab))).toBe('ab');
    expect(bytesToHex(u16be(0x0003))).toBe('0003');
    expect(bytesToHex(u32be(0x01020304))).toBe('01020304');
    expect(bytesToHex(u64be(0x010203040506n))).toBe('0000010203040506');
    expect(bytesToHex(u64be(42))).toBe('000000000000002a');
    expect(bytesToHex(lv8(ascii('hi')))).toBe('026869');
    expect(bytesToHex(lv16(ascii('hi')))).toBe('00026869');

    expect(() => u8(-1)).toThrow();
    expect(() => u8(256)).toThrow();
    expect(() => u16be(65536)).toThrow();
    expect(() => u32be(-1)).toThrow();
    expect(() => u64be(-1)).toThrow();
    expect(() => lv8(new Uint8Array(256))).toThrow();
    expect(() => lv16(new Uint8Array(65536))).toThrow();
    expect(() => ascii('caf\u00e9')).toThrow();
    expect(() => utf8('abc\0def')).toThrow();

    expect(isAllZero(new Uint8Array(32))).toBe(true);
    expect(isAllZero(new Uint8Array([0, 0, 1]))).toBe(false);
    expect(constantTimeEqual(ascii('abc'), ascii('abc'))).toBe(true);
    expect(constantTimeEqual(ascii('abc'), ascii('abd'))).toBe(false);
    expect(constantTimeEqual(ascii('abc'), ascii('ab'))).toBe(false);
  });
});
