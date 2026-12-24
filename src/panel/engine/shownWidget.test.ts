import { describe, expect, it } from 'vitest';
import type { PanelLayout, PanelWidget, PanelWidgetSize } from '../types';
import { repaginatePanelLayout, type PaginateCapacity } from './paginate';
import { appendWidget, previewDrag } from './panelLayoutOps';
import { keepStoredSizes, repaginateKeepingSizes, shownWidget, shrinkToGrid } from './shownWidget';
import { normalizePanelLayout } from './usePanelLayout';

const w = (id: string, type: string, size: PanelWidgetSize, col = 0, row = 0): PanelWidget => ({ id, type, size, col, row, config: {} });
const deck = (row: number) => w('deck', 'deck', '4x1', 0, row);
const layoutOf = (widgets: PanelWidget[], docked?: PanelWidget): PanelLayout =>
  ({ layoutSchemaVersion: 2, surface: 'monitor', pages: [{ id: 'p1', widgets }], ...(docked ? { docked } : {}) });
const drawn = (layout: PanelLayout, capacity: PaginateCapacity) => repaginatePanelLayout(shrinkToGrid(layout, capacity), capacity);
const LOW: PaginateCapacity = { gridCols: 8, pageRows: 3 };

describe('shrinkToGrid', () => {
  it.each([
    [2, undefined, '4x2', 0],
    [2, 1, '4x2', 0],
    [3, undefined, '4x3', 0],
    [3, 2, '4x2', 0],
    [3, 0, '4x2', 1],
    [4, undefined, '4x4', 0],
    [6, 5, '4x4', 0],
  ] as const)('draws a 4x4 Calculator on %i rows with the Deck docked at row %s as %s', (pageRows, dockRow, size, row) => {
    const layout = layoutOf([w('calc', 'calculator', '4x4')], dockRow === undefined ? undefined : deck(dockRow));
    const calc = drawn(layout, { gridCols: 8, pageRows }).pages[0].widgets.find(o => o.id === 'calc');
    expect(calc).toMatchObject({ size, row });
  });

  it('uses the whole grid when another widget leaves the dock no room', () => {
    const layout = layoutOf([w('calc', 'calculator', '4x4'), w('web', 'web-view', '4x3', 4)], deck(2));
    const shown = drawn(layout, LOW);
    expect(shown.docked).toBeUndefined();
    expect(shown.pages[0].widgets.find(o => o.id === 'calc')?.size).toBe('4x3');
    const once = repaginateKeepingSizes(layout, LOW);
    expect(repaginateKeepingSizes(once, LOW)).toBe(once);
  });

  it('leaves a widget with fixed sizes, and a layout that fits, alone', () => {
    const fits = layoutOf([w('b', 'media', '4x4'), w('c', 'calculator', '4x2', 4)]);
    expect(shrinkToGrid(fits, LOW)).toBe(fits);
  });

  it('keeps the stored 4x4 through a low grid, so it is 4x4 again when there is room', () => {
    const stored = normalizePanelLayout(layoutOf([w('calc', 'calculator', '4x4')], deck(3)), 'monitor', true, { slots: 3, landscape: true });
    const low = keepStoredSizes(drawn(stored, LOW), stored, LOW);
    expect(low.docked?.row).toBe(2);
    expect(low.pages[0].widgets[0].size).toBe('4x4');
    const roomy = drawn(normalizePanelLayout(low, 'monitor', true), { gridCols: 10, pageRows: 6 });
    expect(roomy.pages[0].widgets[0].size).toBe('4x4');
  });

  it('drags the shrunk tile and stores the move at the saved size', () => {
    const stored = layoutOf([w('calc', 'calculator', '4x4')], deck(2));
    const moved = previewDrag(drawn(stored, LOW), 'calc', 'p1', 4, 0, LOW)!;
    expect(moved.pages[0].widgets[0]).toMatchObject({ size: '4x2', col: 4 });
    expect(keepStoredSizes(moved, stored, LOW).pages[0].widgets[0]).toMatchObject({ size: '4x4', col: 4, row: 0 });
  });

  it('adds beside the shrunk tile on the same page, and it stays there on the next load', () => {
    const stored = layoutOf([w('calc', 'calculator', '4x4')], deck(2));
    const added = keepStoredSizes(appendWidget(drawn(stored, LOW), w('clock', 'clock', '2x2'), LOW), stored, LOW);
    expect(added.pages).toHaveLength(1);
    expect(repaginateKeepingSizes(added, LOW)).toBe(added);
    const again = drawn(added, LOW);
    expect(again.pages.map(p => p.widgets.map(o => [o.id, o.size, o.col]))).toEqual([[['calc', '4x2', 0], ['clock', '2x2', 4]]]);
  });

  it('stores a size the user picked on the low grid', () => {
    const stored = layoutOf([w('calc', 'calculator', '4x4')]);
    const picked = layoutOf([w('calc', 'calculator', '4x2')]);
    expect(keepStoredSizes(picked, stored, LOW)).toEqual(picked);
  });
});

describe('repaginateKeepingSizes', () => {
  it('settles in one pass with the saved size kept', () => {
    const once = repaginateKeepingSizes(layoutOf([w('calc', 'calculator', '4x4', 0, 2), w('clock', 'clock', '2x2', 4)], deck(5)), LOW);
    expect(once.pages[0].widgets.map(o => [o.size, o.col, o.row])).toEqual([['4x4', 0, 0], ['2x2', 4, 0]]);
    expect(repaginateKeepingSizes(once, LOW)).toBe(once);
  });
});

describe('shownWidget', () => {
  it('clamps a span wider than the grid and leaves a widget with fixed sizes alone', () => {
    expect(shownWidget(w('a', 'web-view', '8x6'), { cols: 4, rows: 16 }).size).toBe('4x6');
    const media = w('b', 'media', '4x4');
    expect(shownWidget(media, { cols: 8, rows: 3 })).toBe(media);
  });
});
