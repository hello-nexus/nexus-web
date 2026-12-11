import { describe, expect, it } from 'vitest';
import { shapeEye, softLimit, VIEW_RANGE_PITCH_DEG, VIEW_RANGE_YAW_DEG } from './eyeShaping';

const deg = (d: number) => (d * Math.PI) / 180;

describe('softLimit', () => {
  it('leaves small values alone and never reaches the limit', () => {
    expect(softLimit(0.2, 1)).toBe(0.2);
    expect(softLimit(-0.5, 1)).toBe(-0.5);
    for (const a of [0.7, 1, 2, 50]) expect(Math.abs(softLimit(a, 1))).toBeLessThan(1 + 1e-12);
    expect(softLimit(-50, 1)).toBeCloseTo(-1, 6);
  });

  it('eases in: continuous at the knee and slower than the input beyond it', () => {
    const k = 0.8;
    expect(softLimit(k + 1e-9, 1)).toBeCloseTo(k, 6);
    const step = 0.01;
    expect(softLimit(0.9 + step, 1) - softLimit(0.9, 1)).toBeLessThan(step);
    expect(softLimit(0.82, 1) - softLimit(0.81, 1)).toBeGreaterThan(softLimit(0.98, 1) - softLimit(0.97, 1));
  });

  it('is monotonic, so the eye never reverses near the edge', () => {
    let last = -Infinity;
    for (let a = -3; a <= 3; a += 0.05) { const v = softLimit(a, 1); expect(v).toBeGreaterThanOrEqual(last); last = v; }
  });
});

describe('shapeEye', () => {
  const dist = 12;
  const at = (yawDeg: number, pitchDeg: number) => {
    const y = deg(yawDeg); const p = deg(pitchDeg);
    return { x: dist * Math.cos(p) * Math.sin(y), y: dist * Math.sin(p), z: dist * Math.cos(p) * Math.cos(y) };
  };
  const anglesOf = (e: { x: number; y: number; z: number }) => ({
    yaw: (Math.atan2(e.x, e.z) * 180) / Math.PI,
    pitch: (Math.atan2(e.y, Math.hypot(e.x, e.z)) * 180) / Math.PI,
  });

  it('keeps the eye on the display normal and its distance', () => {
    const e = shapeEye({ x: 0, y: 0, z: 12 }, { gain: 0.5, range: 1 });
    expect(e).toEqual({ x: 0, y: 0, z: 12 });
    const far = shapeEye(at(80, 70), { gain: 1, range: 1 });
    expect(Math.hypot(far.x, far.y, far.z)).toBeCloseTo(dist, 9);
  });

  it('gains the angles down inside the free range', () => {
    expect(anglesOf(shapeEye(at(10, 6), { gain: 0.5, range: 1 })).yaw).toBeCloseTo(5, 6);
  });

  it('closes the range softly at the default sideways and up/down limits', () => {
    const a = anglesOf(shapeEye(at(89, 80), { gain: 1, range: 1 }));
    expect(a.yaw).toBeLessThan(VIEW_RANGE_YAW_DEG);
    expect(a.yaw).toBeGreaterThan(VIEW_RANGE_YAW_DEG - 3);
    expect(a.pitch).toBeLessThan(VIEW_RANGE_PITCH_DEG);
    expect(a.pitch).toBeGreaterThan(VIEW_RANGE_PITCH_DEG - 3);
  });

  it('scales the range', () => {
    expect(anglesOf(shapeEye(at(80, 0), { gain: 1, range: 0.5 })).yaw).toBeLessThan(VIEW_RANGE_YAW_DEG / 2);
  });
});
