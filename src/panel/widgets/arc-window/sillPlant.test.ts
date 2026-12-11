import { describe, expect, it } from 'vitest';
import { cylinderPoint } from './curvedWindow';
import { PLANT_MIN_REVEAL_IN, plantBase, plantBuffers, type PlantParams } from './sillPlant';

const horizontal: PlantParams = { widthIn: 5.6, heightIn: 2.7, curveRad: Math.PI / 2, mount: 'horizontal' };
const vertical: PlantParams = { ...horizontal, mount: 'vertical' };

describe('plantBuffers', () => {
  it('is empty when the sill is too shallow to hold it', () => {
    expect(plantBuffers(horizontal, PLANT_MIN_REVEAL_IN - 0.01).position).toHaveLength(0);
  });

  it('stands on the sill plane, never below it', () => {
    for (const p of [horizontal, vertical]) {
      const sill = cylinderPoint(0.5, 0, p).y;
      const b = plantBuffers(p, 2);
      for (let i = 1; i < b.position.length; i += 3) expect(b.position[i]).toBeGreaterThanOrEqual(sill - 1e-9);
    }
  });

  it('stays inside the reveal: behind the display edge and in front of the outer opening', () => {
    const depth = 2;
    for (const p of [horizontal, vertical]) {
      const b = plantBuffers(p, depth);
      const base = plantBase(p, depth);
      const edgeZ = base.z + depth * 0.5;
      for (let i = 2; i < b.position.length; i += 3) {
        expect(b.position[i]).toBeLessThan(edgeZ);
        expect(b.position[i]).toBeGreaterThan(edgeZ - depth);
      }
    }
  });

  it('is the same plant every time', () => {
    expect(plantBuffers(horizontal, 1.5).position).toEqual(plantBuffers(horizontal, 1.5).position);
  });

  it('has unit normals and indexes only vertices it has', () => {
    const b = plantBuffers(vertical, 1.5);
    for (let i = 0; i < b.normal.length; i += 3) expect(Math.hypot(b.normal[i], b.normal[i + 1], b.normal[i + 2])).toBeCloseTo(1, 5);
    expect(Math.max(...b.index)).toBeLessThan(b.position.length / 3);
  });
});
