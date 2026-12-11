import { describe, expect, it } from 'vitest';
import { POV_HEIGHT_LIMIT_IN, POV_OFFSET_LIMIT_IN } from './arcWindowConfig';
import { eyeToPuck, puckToEye } from './puckMath';

describe('puck mapping', () => {
  it('puts the straight-on eye at the middle of the canvas', () => {
    expect(eyeToPuck(0, 0)).toEqual({ x: 0.5, y: 0.5 });
    expect(puckToEye({ x: 0.5, y: 0.5 })).toEqual({ povX: 0, povY: 0 });
  });

  it('puts an eye to the right and up right of and above the middle, to the edge at its range', () => {
    const p = eyeToPuck(POV_OFFSET_LIMIT_IN, POV_HEIGHT_LIMIT_IN);
    expect(p.x).toBe(1);
    expect(p.y).toBe(0);
    expect(eyeToPuck(-POV_OFFSET_LIMIT_IN, -POV_HEIGHT_LIMIT_IN)).toEqual({ x: 0, y: 1 });
  });

  it('round-trips inside the range and holds positions past the edge at the range', () => {
    const e = puckToEye(eyeToPuck(1.5, -1));
    expect(e.povX).toBeCloseTo(1.5, 9);
    expect(e.povY).toBeCloseTo(-1, 9);
    expect(puckToEye({ x: 3, y: -2 })).toEqual({ povX: POV_OFFSET_LIMIT_IN, povY: POV_HEIGHT_LIMIT_IN });
  });
});
