import { describe, expect, it } from 'vitest';
import { cylinderPoint } from '../../curvedWindow';
import { buildRoom, ROOM, ROOM_BOX } from './roomLayout';

describe('the room', () => {
  it('is open toward the viewer at the display apex plane and wider than the display for every mount and curve', () => {
    // A ray from any eye through any display point starts inside the room's cross-section and runs toward -z, so it
    // meets a wall; that holds while the display outline lies inside the room and the display is not in front of z = 0.
    for (const mount of ['horizontal', 'vertical'] as const) {
      for (const deg of [0, 30, 60, 90, 120, 150]) {
        const p = { widthIn: 5.6, heightIn: 2.7, curveRad: (deg * Math.PI) / 180, mount };
        for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
          const d = cylinderPoint(i / 24, j / 24, p);
          expect(Math.abs(d.x)).toBeLessThan(ROOM.halfW);
          expect(d.y).toBeGreaterThan(ROOM.floorY);
          expect(d.y).toBeLessThan(ROOM.ceilY);
          expect(d.z).toBeLessThanOrEqual(1e-9);
        }
      }
    }
    expect(ROOM_BOX.max[2]).toBe(0);
  });

  it('has a floor, ceiling and three walls that face inward', () => {
    const { builder } = buildRoom();
    // The first five pieces added are the shell; each has a single normal, pointing into the room.
    const inward = [[0, 1, 0], [0, -1, 0], [0, 0, 1], [1, 0, 0], [-1, 0, 0]];
    const seen = new Set<string>();
    for (let i = 0; i < builder.normal.length; i += 3) seen.add(`${Math.round(builder.normal[i])},${Math.round(builder.normal[i + 1])},${Math.round(builder.normal[i + 2])}`);
    for (const n of inward) expect(seen.has(n.join(','))).toBe(true);
  });
});
