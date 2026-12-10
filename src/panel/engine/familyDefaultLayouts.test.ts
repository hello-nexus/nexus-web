import { describe, expect, it } from 'vitest';
import { defaultLayoutForSurface } from './defaultLayout';
import { PANEL_FAMILY_DEFAULT_WIDGETS } from './familyDefaultLayouts';
import { HORIZON_FAMILY } from '../types';

describe('family default layouts', () => {
  it('gives a fresh Horizon panel its portrait stack', () => {
    const layout = defaultLayoutForSurface('monitor', HORIZON_FAMILY);
    const widgets = layout.pages[0].widgets;
    expect(widgets.map(w => [w.type, w.size, w.col, w.row])).toEqual([
      ['clock', '4x4', 0, 0],
      ['calendar', '4x2', 0, 4],
      ['monitoring', '2x2', 0, 6],
      ['weather', '2x2', 2, 6],
      ['media', '4x4', 0, 8],
      ['deck', '4x1', 0, 15],
    ]);
    expect(layout.surface).toBe('monitor');
  });

  it('stacks without overlap inside four columns and leaves a gap above the bottom row', () => {
    const rects = PANEL_FAMILY_DEFAULT_WIDGETS[HORIZON_FAMILY].map(w => {
      const [c, r] = w.size.split('x').map(Number);
      return { l: w.col, t: w.row, r: w.col + c, b: w.row + r };
    });
    for (const a of rects) expect(a.r).toBeLessThanOrEqual(4);
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) expect(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b).toBe(false);
    }
    expect(Math.max(...rects.slice(0, -1).map(x => x.b))).toBeLessThan(rects[rects.length - 1].t);
  });

  it('gives each fresh layout its own ids and leaves other families on the surface default', () => {
    const a = defaultLayoutForSurface('monitor', HORIZON_FAMILY).pages[0].widgets;
    const b = defaultLayoutForSurface('monitor', HORIZON_FAMILY).pages[0].widgets;
    expect(a[0].id).not.toBe(b[0].id);
    expect(defaultLayoutForSurface('monitor', 'xeneon-edge').pages[0].widgets.map(w => w.type)).not.toContain('deck');
    expect(defaultLayoutForSurface('monitor').pages[0].widgets.map(w => w.type)).not.toContain('deck');
  });
});
