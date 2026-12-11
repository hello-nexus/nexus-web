import { describe, expect, it } from 'vitest';
import { ARC_DIAGONAL_IN, cylinderPoint, displaySize, eyeImageCoord, viewBounds, viewTangents, type WindowParams } from './curvedWindow';

const base: WindowParams = {
  widthIn: 5.6,
  heightIn: 2.7,
  curveRad: Math.PI / 3,
  mount: 'horizontal',
  eye: { x: 0, y: 0, z: 14 },
};

describe('displaySize', () => {
  it('keeps the diagonal and the aspect', () => {
    const { widthIn, heightIn } = displaySize(ARC_DIAGONAL_IN, 1120 / 540);
    expect(Math.hypot(widthIn, heightIn)).toBeCloseTo(ARC_DIAGONAL_IN, 6);
    expect(widthIn / heightIn).toBeCloseTo(1120 / 540, 6);
  });

  it('falls back to a square for a bad aspect', () => {
    const { widthIn, heightIn } = displaySize(ARC_DIAGONAL_IN, 0);
    expect(widthIn).toBeCloseTo(heightIn, 9);
  });
});

describe('cylinderPoint', () => {
  it('puts the center at the origin', () => {
    const c = cylinderPoint(0.5, 0.5, base);
    expect(c.x).toBeCloseTo(0, 9);
    expect(c.y).toBeCloseTo(0, 9);
    expect(c.z).toBeCloseTo(0, 9);
  });

  it('bends the edges away from the viewer with arc length preserved', () => {
    const edge = cylinderPoint(1, 0.5, base);
    expect(edge.z).toBeLessThan(0);
    const radius = base.widthIn / base.curveRad;
    expect(Math.hypot(edge.x, edge.z + radius)).toBeCloseTo(radius, 6);
    expect(Math.atan2(edge.x, edge.z + radius)).toBeCloseTo(base.curveRad / 2, 6);
  });

  it('is flat across the straight axis', () => {
    const top = cylinderPoint(0.2, 1, base);
    const bottom = cylinderPoint(0.2, 0, base);
    expect(top.z).toBeCloseTo(bottom.z, 9);
    expect(top.y - bottom.y).toBeCloseTo(base.heightIn, 9);
  });

  it('curves along y when mounted vertically', () => {
    const v = { ...base, mount: 'vertical' as const };
    const top = cylinderPoint(0.5, 1, v);
    expect(top.z).toBeLessThan(0);
    expect(cylinderPoint(1, 0.5, v).z).toBeCloseTo(0, 9);
  });

  it('degenerates to a plane without a curve', () => {
    const flat = cylinderPoint(1, 0.5, { ...base, curveRad: 0 });
    expect(flat.x).toBeCloseTo(base.widthIn / 2, 9);
    expect(flat.z).toBe(0);
  });
});

describe('view projection', () => {
  it('looks straight ahead through the center for an on-axis eye', () => {
    const { tx, ty } = viewTangents(0.5, 0.5, base);
    expect(tx).toBeCloseTo(0, 9);
    expect(ty).toBeCloseTo(0, 9);
  });

  it('shifts the visible window the opposite way when the eye moves', () => {
    const left = viewTangents(0.5, 0.5, { ...base, eye: { x: -3, y: 0, z: 14 } });
    expect(left.tx).toBeGreaterThan(0);
    const up = viewTangents(0.5, 0.5, { ...base, eye: { x: 0, y: 3, z: 14 } });
    expect(up.ty).toBeLessThan(0);
  });

  it('matches the flat-window perspective for a flat display', () => {
    const flat = { ...base, curveRad: 0 };
    expect(viewTangents(1, 0.5, flat).tx).toBeCloseTo(base.widthIn / 2 / 14, 9);
  });

  it('bounds every pixel and maps them into the unit square', () => {
    const bounds = viewBounds(base);
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5], [0.13, 0.77]]) {
      const { s, t } = eyeImageCoord(u, v, base, bounds);
      expect(s).toBeGreaterThan(0);
      expect(s).toBeLessThan(1);
      expect(t).toBeGreaterThan(0);
      expect(t).toBeLessThan(1);
    }
  });
});
