import { describe, expect, it } from 'vitest';
import { cylinderPoint } from './curvedWindow';
import { revealBackZ, revealBuffers, type RevealGeometryParams } from './revealGeometry';

const p: RevealGeometryParams = { widthIn: 5.6, heightIn: 2.7, curveRad: Math.PI / 3, mount: 'horizontal' };

describe('revealBuffers', () => {
  it('is empty without a depth', () => {
    expect(revealBuffers(p, 0).position).toHaveLength(0);
    expect(revealBuffers(p, -1).index).toHaveLength(0);
  });

  it('starts every wall on the display edge and ends them all on one flat plane behind the most recessed edge', () => {
    const b = revealBuffers(p, 1.5);
    const top = cylinderPoint(0.5, 1, p);
    const end = cylinderPoint(1, 1, p);
    const backZ = revealBackZ(p, 1.5);
    expect(backZ).toBeCloseTo(Math.min(top.z, end.z) - 1.5, 9);
    let near = false;
    let far = false;
    for (let i = 0; i < b.position.length; i += 3) {
      const [x, y, z] = [b.position[i], b.position[i + 1], b.position[i + 2]];
      if (Math.abs(x - top.x) < 1e-6 && Math.abs(y - top.y) < 1e-6) {
        if (Math.abs(z - top.z) < 1e-6) near = true;
        if (Math.abs(z - backZ) < 1e-6) far = true;
      }
      expect(z).toBeGreaterThanOrEqual(backZ - 1e-9);
    }
    expect(near).toBe(true);
    expect(far).toBe(true);
  });

  it('never reaches in front of the display edges, so a wall cannot meet the viewer', () => {
    const b = revealBuffers(p, 2);
    const frontMost = cylinderPoint(0.5, 0.5, p).z;
    for (let i = 2; i < b.position.length; i += 3) expect(b.position[i]).toBeLessThanOrEqual(frontMost + 1e-9);
  });

  it('points every normal toward the middle of the opening, square to the sweep', () => {
    const b = revealBuffers(p, 1);
    for (let i = 0; i < b.normal.length; i += 3) {
      expect(b.normal[i + 2]).toBe(0);
      expect(Math.hypot(b.normal[i], b.normal[i + 1])).toBeCloseTo(1, 6);
      const towardCenter = b.normal[i] * -b.position[i] + b.normal[i + 1] * -b.position[i + 1];
      expect(towardCenter).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('measures corner distance from zero at the corners', () => {
    const b = revealBuffers(p, 1);
    expect(Math.min(...b.corner)).toBe(0);
    expect(Math.max(...b.corner)).toBeCloseTo(p.widthIn / 2, 6);
  });

  it('builds the same walls for a vertical mount', () => {
    const v = revealBuffers({ ...p, mount: 'vertical' }, 1);
    expect(v.index.length).toBe(revealBuffers(p, 1).index.length);
    expect(Math.max(...v.corner)).toBeCloseTo(p.widthIn / 2, 6);
  });
});
