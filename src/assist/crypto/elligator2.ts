// Fixed-limb Elligator 2 map for Curve25519 over GF(2^255 - 19).
// Spec: draft-irtf-cfrg-cpace-21 Appendix A.5, RFC 9380 Section 6.7.1,
// and Nexus Assist Spec Section 8.2 item 8.
//
// Arithmetic representation:
//   16 signed-integer limbs in Float64Array, radix 2^16:
//   value = sum_{i=0..15} limb[i] * 2^(16*i) mod (2^255 - 19).
//
// Exactness / carry bounds:
//   After feCarry (2 passes), limbs satisfy:
//     0 <= limb[0] <= 65573  (< 2^16 + 38)
//     0 <= limb[1..15] <= 65535
//   In feMul(o, a, b) on carried operands:
//     - Raw convolution t[k] = sum a[i]*b[j] has at most 16 terms:
//       max |t[k]| <= 16 * 65573^2 < 6.88e10 < 2^37.
//     - Folding t[i] += 38 * t[i + 16] (i = 0..14):
//       max |t[i]| <= 16 * 65573^2 + 38 * 15 * 65573^2 = 586 * 65573^2 < 2.52e12 < 2^42.
//   Every intermediate stays strictly below Number.MAX_SAFE_INTEGER (2^53 - 1 ~= 9.01e15),
//   so IEEE-754 float64 arithmetic is exact with zero rounding and zero BigInt allocations.
//
// Branchless selection:
//   Uses draft-21 Appendix A.5 formula:
//     x = epsilon * v - (1 - epsilon) * (A / 2) mod p
//   where A = 486662, A / 2 = 243331, and epsilon in {1, p - 1} = {1, -1}.

import { AssistCryptoError } from './errors.ts';

type Fe = Float64Array;

function feNew(): Fe {
  return new Float64Array(16);
}

function feCarry(o: Fe): void {
  // Pass 1: reduce limbs from up to ~2^42 into [0, 65535], wrapping top carry * 38 into o[0].
  let c = 0;
  for (let i = 0; i < 16; i++) {
    const v = o[i] + c;
    c = Math.floor(v / 65536);
    o[i] = v - c * 65536;
  }
  o[0] += 38 * c;

  // Pass 2: propagate carry out of o[0] so o[1..15] in [0, 65535] and o[0] in [0, 65573].
  c = 0;
  for (let i = 0; i < 16; i++) {
    const v = o[i] + c;
    c = Math.floor(v / 65536);
    o[i] = v - c * 65536;
  }
  o[0] += 38 * c;
}

function feAdd(o: Fe, a: Fe, b: Fe): void {
  for (let i = 0; i < 16; i++) {
    o[i] = a[i] + b[i];
  }
  feCarry(o);
}

function feSub(o: Fe, a: Fe, b: Fe): void {
  for (let i = 0; i < 16; i++) {
    o[i] = a[i] - b[i];
  }
  feCarry(o);
}

function feNeg(o: Fe, a: Fe): void {
  for (let i = 0; i < 16; i++) {
    o[i] = -a[i];
  }
  feCarry(o);
}

function feMul(o: Fe, a: Fe, b: Fe, scratch: Float64Array): void {
  scratch.fill(0);
  for (let i = 0; i < 16; i++) {
    const ai = a[i];
    for (let j = 0; j < 16; j++) {
      scratch[i + j] += ai * b[j];
    }
  }
  for (let i = 0; i < 15; i++) {
    scratch[i] += 38 * scratch[i + 16];
  }
  for (let i = 0; i < 16; i++) {
    o[i] = scratch[i];
  }
  feCarry(o);
}

function feSq(o: Fe, a: Fe, scratch: Float64Array): void {
  feMul(o, a, a, scratch);
}

function feSqN(o: Fe, a: Fe, count: number, scratch: Float64Array): void {
  feSq(o, a, scratch);
  for (let i = 1; i < count; i++) {
    feSq(o, o, scratch);
  }
}

// Constant-time select: if swap === 1, copy b into a; if swap === 0, keep a.
function feCSelect(a: Fe, b: Fe, swap: number): void {
  const keep = 1 - swap;
  for (let i = 0; i < 16; i++) {
    a[i] = keep * a[i] + swap * b[i];
  }
}

// Decode 32-byte little-endian Curve25519 u-coordinate (clearing bit 255 per RFC 7748).
function feFromBytes(o: Fe, bytes: Uint8Array): void {
  for (let i = 0; i < 16; i++) {
    o[i] = bytes[2 * i] + (bytes[2 * i + 1] << 8);
  }
  o[15] &= 0x7fff;
}

// Canonical little-endian encoding in [0, p - 1] with zero secret-dependent branches.
function feToBytes(out: Uint8Array, n: Fe): void {
  const t = feNew();
  const m = feNew();
  try {
    t.set(n);
    feCarry(t);
    feCarry(t);
    feCarry(t);

    // After 3 carries, t represents an integer in [0, 2^256 - 1] < 3*p.
    // Two constant-time conditional subtractions of p = 2^255 - 19 reduce to [0, p - 1].
    for (let j = 0; j < 2; j++) {
      m[0] = t[0] - 0xffed;
      for (let i = 1; i < 15; i++) {
        m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1);
        m[i - 1] &= 0xffff;
      }
      m[15] = t[15] - 0x7fff - ((m[14] >> 16) & 1);
      const borrow = (m[15] >> 16) & 1;
      m[14] &= 0xffff;
      feCSelect(t, m, 1 - borrow);
    }

    for (let i = 0; i < 16; i++) {
      const limb = t[i] | 0;
      out[2 * i] = limb & 0xff;
      out[2 * i + 1] = (limb >>> 8) & 0xff;
    }
  } finally {
    t.fill(0);
    m.fill(0);
  }
}

// Shared fixed addition chain computing:
//   out250m1 = z^(2^250 - 1)
//   out2 = z^2, out4 = z^4, out11 = z^11
// Used for both:
//   p - 2       = 2^255 - 21 = (2^250 - 1) * 2^5 + 11
//   (p - 1) / 2 = 2^254 - 10 = (2^250 - 1) * 2^4 + 6  (where z^6 = z^4 * z^2)
function fePow250m1(
  out250m1: Fe,
  out2: Fe,
  out4: Fe,
  out11: Fe,
  z: Fe,
  scratch: Float64Array,
): void {
  const z9 = feNew();
  const t0 = feNew();
  const z2p5m1 = feNew();
  const z2p10m1 = feNew();
  const z2p20m1 = feNew();
  const z2p40m1 = feNew();
  const z2p50m1 = feNew();
  const z2p100m1 = feNew();
  const z2p200m1 = feNew();
  try {
    feSq(out2, z, scratch); // z^2
    feSq(out4, out2, scratch); // z^4
    feSq(t0, out4, scratch); // z^8
    feMul(z9, t0, z, scratch); // z^9
    feMul(out11, z9, out2, scratch); // z^11
    feSq(t0, out11, scratch); // z^22
    feMul(z2p5m1, t0, z9, scratch); // z^(2^5 - 1)

    feSqN(t0, z2p5m1, 5, scratch);
    feMul(z2p10m1, t0, z2p5m1, scratch); // z^(2^10 - 1)

    feSqN(t0, z2p10m1, 10, scratch);
    feMul(z2p20m1, t0, z2p10m1, scratch); // z^(2^20 - 1)

    feSqN(t0, z2p20m1, 20, scratch);
    feMul(z2p40m1, t0, z2p20m1, scratch); // z^(2^40 - 1)

    feSqN(t0, z2p40m1, 10, scratch);
    feMul(z2p50m1, t0, z2p10m1, scratch); // z^(2^50 - 1)

    feSqN(t0, z2p50m1, 50, scratch);
    feMul(z2p100m1, t0, z2p50m1, scratch); // z^(2^100 - 1)

    feSqN(t0, z2p100m1, 100, scratch);
    feMul(z2p200m1, t0, z2p100m1, scratch); // z^(2^200 - 1)

    feSqN(t0, z2p200m1, 50, scratch);
    feMul(out250m1, t0, z2p50m1, scratch); // z^(2^250 - 1)
  } finally {
    z9.fill(0);
    t0.fill(0);
    z2p5m1.fill(0);
    z2p10m1.fill(0);
    z2p20m1.fill(0);
    z2p40m1.fill(0);
    z2p50m1.fill(0);
    z2p100m1.fill(0);
    z2p200m1.fill(0);
  }
}

// Compute z^(p - 2) = z^(2^255 - 21) mod p.
function feInvert(out: Fe, z: Fe, scratch: Float64Array): void {
  const z250m1 = feNew();
  const z2 = feNew();
  const z4 = feNew();
  const z11 = feNew();
  const t = feNew();
  try {
    fePow250m1(z250m1, z2, z4, z11, z, scratch);
    feSqN(t, z250m1, 5, scratch);
    feMul(out, t, z11, scratch);
  } finally {
    z250m1.fill(0);
    z2.fill(0);
    z4.fill(0);
    z11.fill(0);
    t.fill(0);
  }
}

// Compute Legendre symbol z^((p - 1) / 2) = z^(2^254 - 10) mod p.
function feLegendre(out: Fe, z: Fe, scratch: Float64Array): void {
  const z250m1 = feNew();
  const z2 = feNew();
  const z4 = feNew();
  const z11 = feNew();
  const z6 = feNew();
  const t = feNew();
  try {
    fePow250m1(z250m1, z2, z4, z11, z, scratch);
    feMul(z6, z4, z2, scratch);
    feSqN(t, z250m1, 4, scratch);
    feMul(out, t, z6, scratch);
  } finally {
    z250m1.fill(0);
    z2.fill(0);
    z4.fill(0);
    z11.fill(0);
    z6.fill(0);
    t.fill(0);
  }
}

// Constants in 16-limb radix 2^16:
// ONE    = 1
// FE_A   = 486662 = 7 * 65536 + 27910 (0x0007, 0x6d06)
// HALF_A = 243331 = 3 * 65536 + 46723 (0x0003, 0xb683)
const FE_ONE = new Float64Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const FE_A = new Float64Array([486662 & 0xffff, 486662 >>> 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const FE_HALF_A = new Float64Array([243331 & 0xffff, 243331 >>> 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

/**
 * Elligator 2 map from a 32-byte little-endian field element (bit 255 cleared)
 * to a canonical 32-byte Curve25519 Montgomery u-coordinate.
 *
 * Uses fixed-limb radix-2^16 Float64Array arithmetic with branchless Appendix A.5
 * selection and wipes all intermediate field buffers in finally.
 */
export function elligator2Curve25519Bytes(uBytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (uBytes.length !== 32) {
    throw new AssistCryptoError('INVALID_INPUT', `Expected 32-byte Elligator 2 input, got ${uBytes.length}`);
  }

  const scratch = new Float64Array(31);
  const r = feNew();
  const r2 = feNew();
  const twoR2 = feNew();
  const denom = feNew();
  const invDenom = feNew();
  const aInvDenom = feNew();
  const v = feNew();
  const v2 = feNew();
  const v3 = feNew();
  const av2 = feNew();
  const gx = feNew();
  const eps = feNew();
  const oneMinusEps = feNew();
  const term1 = feNew();
  const term2 = feNew();
  const x = feNew();

  try {
    feFromBytes(r, uBytes);
    feSq(r2, r, scratch); // r^2
    feAdd(twoR2, r2, r2); // 2 * r^2 (Z = 2)
    feAdd(denom, FE_ONE, twoR2); // 1 + 2 * r^2 (never 0 mod p)
    feInvert(invDenom, denom, scratch); // (1 + 2 * r^2)^(-1)
    feMul(aInvDenom, FE_A, invDenom, scratch); // A / (1 + 2 * r^2)
    feNeg(v, aInvDenom); // v = -A / (1 + 2 * r^2)

    feSq(v2, v, scratch); // v^2
    feMul(v3, v2, v, scratch); // v^3
    feMul(av2, FE_A, v2, scratch); // A * v^2
    feAdd(gx, v3, av2); // v^3 + A * v^2
    feAdd(gx, gx, v); // gx = v^3 + A * v^2 + v (never 0 mod p)

    feLegendre(eps, gx, scratch); // epsilon in {1, p - 1}

    // Branchless Appendix A.5: x = epsilon * v - (1 - epsilon) * (A / 2) mod p
    feSub(oneMinusEps, FE_ONE, eps);
    feMul(term1, eps, v, scratch);
    feMul(term2, oneMinusEps, FE_HALF_A, scratch);
    feSub(x, term1, term2);

    const out = new Uint8Array(new ArrayBuffer(32));
    feToBytes(out, x);
    return out;
  } finally {
    scratch.fill(0);
    r.fill(0);
    r2.fill(0);
    twoR2.fill(0);
    denom.fill(0);
    invDenom.fill(0);
    aInvDenom.fill(0);
    v.fill(0);
    v2.fill(0);
    v3.fill(0);
    av2.fill(0);
    gx.fill(0);
    eps.fill(0);
    oneMinusEps.fill(0);
    term1.fill(0);
    term2.fill(0);
    x.fill(0);
  }
}
