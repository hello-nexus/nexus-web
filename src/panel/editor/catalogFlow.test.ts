import { describe, expect, it } from 'vitest';
import { flowTiles } from './catalogFlow';

describe('flowTiles', () => {
  it('keeps the given order, wrapping to a new row when a tile does not fit', () => {
    const placed = flowTiles([
      { type: 'a', size: '2x2' }, { type: 'b', size: '2x2' }, { type: 'c', size: '2x2' }, { type: 'd', size: '2x2' },
    ], 4);
    expect(placed.map(w => [w.type, w.col, w.row])).toEqual([['a', 0, 0], ['b', 2, 0], ['c', 0, 2], ['d', 2, 2]]);
  });

  it('never moves a small tile ahead of, or back into a gap before, a larger one', () => {
    const placed = flowTiles([
      { type: 'a', size: '2x2' }, { type: 'b', size: '4x2' }, { type: 'c', size: '1x1' },
    ], 4);
    expect(placed.map(w => [w.type, w.col, w.row])).toEqual([['a', 0, 0], ['b', 0, 2], ['c', 0, 4]]);
  });
});
