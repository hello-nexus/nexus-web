import { beforeEach, describe, expect, it } from 'vitest';
import type { PanelLayout, PanelWidget } from '../types';
import { claimPlacement, placementSizes, planWingmanPlacement, resetPlacementClaimsForTests } from './wingmanPlacement';

const capacity = { gridCols: 4, pageRows: 4 };
const TYPE = 'app:local.wingman.cpu';

function layoutOf(widgets: PanelWidget[]): PanelLayout {
  return { layoutSchemaVersion: 1, surface: 'desktop', pages: [{ id: 'p1', widgets }] };
}
const filler = (id: string, size: PanelWidget['size'], col: number, row: number): PanelWidget => ({ id, type: 'x', size, col, row });

describe('placementSizes', () => {
  it('tries the requested size first, then the rest smallest first', () => {
    expect(placementSizes({ sizes: ['4x4', '2x2', '4x2'], defaultSize: '2x2' }, '4x2')).toEqual(['4x2', '2x2', '4x4']);
  });

  it('ignores a requested size the widget does not offer', () => {
    expect(placementSizes({ sizes: ['2x2', '4x2'], defaultSize: '2x2' }, '4x4')).toEqual(['2x2', '4x2']);
  });

  it('falls back to the default size when the listing names no sizes', () => {
    expect(placementSizes({ defaultSize: '4x2' }, undefined)).toEqual(['4x2']);
  });
});

describe('planWingmanPlacement', () => {
  it('adds the widget in the first free rectangle at the requested size', () => {
    const next = planWingmanPlacement(layoutOf([filler('a', '2x2', 0, 0)]), TYPE, ['2x2'], capacity);
    const added = next?.pages[0].widgets.find(w => w.type === TYPE);
    expect(added).toMatchObject({ size: '2x2', col: 2, row: 0 });
  });

  it('falls back to a smaller size when the requested one no longer fits', () => {
    const full = layoutOf([filler('a', '4x2', 0, 0), filler('b', '2x2', 0, 2)]);
    const next = planWingmanPlacement(full, TYPE, ['4x2', '2x2'], capacity);
    expect(next?.pages[0].widgets.find(w => w.type === TYPE)).toMatchObject({ size: '2x2', col: 2, row: 2 });
  });

  it('returns null and leaves the layout alone when nothing fits', () => {
    const full = layoutOf([filler('a', '4x4', 0, 0)]);
    expect(planWingmanPlacement(full, TYPE, ['2x2'], capacity)).toBeNull();
  });

  it('applies the widget default config for the size it landed at', () => {
    const next = planWingmanPlacement(layoutOf([]), TYPE, ['2x2'], capacity, size => ({ size }));
    expect(next?.pages[0].widgets[0].config).toEqual({ size: '2x2' });
  });
});

describe('claimPlacement', () => {
  beforeEach(() => { resetPlacementClaimsForTests(); });

  it('lets the first claim of a request through and refuses the repeat', () => {
    expect(claimPlacement('req-1')).toBe(true);
    expect(claimPlacement('req-1')).toBe(false);
    expect(claimPlacement('req-2')).toBe(true);
  });

  it('refuses a request another window already claimed through shared storage', () => {
    window.localStorage.setItem('nexus.wingman.placeClaims', JSON.stringify(['req-9']));
    expect(claimPlacement('req-9')).toBe(false);
  });
});
