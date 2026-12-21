import { describe, expect, it } from 'vitest';
import type { PanelLayout, PanelWidget, PanelWidgetSize } from '../types';
import { repaginatePanelLayout } from './paginate';
import { shownWidget } from './shownWidget';
import { normalizePanelLayout } from './usePanelLayout';

const w = (id: string, type: string, size: PanelWidgetSize, col = 0, row = 0): PanelWidget => ({ id, type, size, col, row, config: {} });
const deck = (row: number) => w('deck', 'deck', '4x1', 0, row);

describe('shownWidget', () => {
  it.each([
    [2, undefined, '4x2', 0],
    [3, undefined, '4x3', 0],
    [3, 2, '4x2', 0],
    [3, 0, '4x2', 1],
    [4, undefined, '4x4', 0],
    [6, 5, '4x4', 0],
  ] as const)('draws a 4x4 Calculator on %i rows with the Deck docked at row %s as %s', (rows, dockRow, size, row) => {
    expect(shownWidget(w('calc', 'calculator', '4x4'), dockRow === undefined ? undefined : deck(dockRow), { cols: 8, rows })).toMatchObject({ size, row });
  });

  it('shrinks a freeform span and leaves a widget with fixed sizes alone', () => {
    expect(shownWidget(w('a', 'web-view', '8x6'), undefined, { cols: 4, rows: 16 }).size).toBe('4x6');
    const media = w('b', 'media', '4x4');
    expect(shownWidget(media, undefined, { cols: 8, rows: 3 })).toBe(media);
  });

  it('keeps the stored 4x4 through a low grid, so it is 4x4 again when there is room', () => {
    const layout: PanelLayout = { layoutSchemaVersion: 2, surface: 'monitor', pages: [{ id: 'p1', widgets: [w('calc', 'calculator', '4x4')] }], docked: deck(3) };
    const low = repaginatePanelLayout(normalizePanelLayout(layout, 'monitor', true, { slots: 3, landscape: true }), { gridCols: 8, pageRows: 3 });
    expect(shownWidget(low.pages[0].widgets[0], low.docked, { cols: 8, rows: 3 })).toMatchObject({ size: '4x2', row: 0 });
    expect(low.docked?.row).toBe(2);

    const roomy = repaginatePanelLayout(normalizePanelLayout(low, 'monitor', true), { gridCols: 10, pageRows: 6 });
    expect(shownWidget(roomy.pages[0].widgets[0], roomy.docked, { cols: 10, rows: 6 }).size).toBe('4x4');
  });
});
