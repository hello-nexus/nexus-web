// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { PanelLayout, PanelWidget, PanelWidgetSize } from '../../types';
import { APP_REGISTRY, freeformMinSpanOf, keepsFreeformSpan, sizesForSurface } from '../registry';
import { snapLegacySize } from '../../engine/legacySize';
import { freeformSnapSpans, spanToSize } from '../../engine/freeformResize';
import { sizeToSpan } from '../../engine/grid';
import { repaginatePanelLayout, type PaginateCapacity } from '../../engine/paginate';
import { placedSize, shownWidget } from '../../engine/shownWidget';
import { tryResizeWidget } from '../../engine/panelLayoutOps';
import { normalizePanelLayout } from '../../engine/usePanelLayout';
import { adaptiveLayout } from './calculatorLayout';

const { meta } = APP_REGISTRY.calculator;
const spansOn = (cols: number, rows: number) => freeformSnapSpans(sizesForSurface(meta, 'monitor', true), { cols, rows }, true, freeformMinSpanOf(meta, 4)).map(spanToSize);
const reachable = spansOn(16, 16);
const ESSENTIAL = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '+', '-', 'x', '/', '=', 'AC', 'DEL', '%'];
const SMALLER = ['2x2', '2x3', '3x2', '3x3', '2x4', '3x4', '1x6', '3x8', '4x1', '8x1'] as const;

describe('calculator sizes', () => {
  it('resizes to any span from 4x2 up, and to nothing narrower or lower', () => {
    expect(reachable).toEqual(expect.arrayContaining(['4x2', '4x3', '4x4', '5x2', '6x2', '8x2', '7x5', '4x16', '16x16']));
    expect(reachable).toHaveLength(13 * 15);
    for (const size of reachable) {
      const { cols, rows } = sizeToSpan(size);
      expect(cols >= 4 && rows >= 2, size).toBe(true);
    }
  });

  it('keeps the 4x2 and 4x4 buttons only', () => {
    expect(sizesForSurface(meta, 'monitor', true)).toEqual(['4x2', '4x4']);
  });

  it('offers no freeform span on a grid narrower than four columns', () => {
    expect(spansOn(2, 8)).toEqual([]);
    expect(spansOn(4, 2)).toEqual(['4x2']);
  });

  it('keeps every reachable span on reload, and brings a smaller one back at 4x2 or 4x4', () => {
    for (const size of reachable) expect(snapLegacySize('calculator', size), size).toBe(size);
    for (const size of SMALLER) {
      expect(keepsFreeformSpan(meta, size), size).toBe(false);
      expect(['4x2', '4x4'], size).toContain(snapLegacySize('calculator', size));
    }
    expect(snapLegacySize('calculator', '3x2')).toBe('4x2');
    expect(snapLegacySize('calculator', '3x8')).toBe('4x4');
  });

  it.each(['3x2', '2x3', '3x3', '2x4'] as const)('loads a saved %s at 4x2 without covering its neighbor', saved => {
    const w = (id: string, type: string, size: PanelWidgetSize, col: number): PanelWidget => ({ id, type, size, col, row: 0, config: {} });
    const stored: PanelLayout = { layoutSchemaVersion: 2, surface: 'monitor', pages: [{ id: 'p1', widgets: [w('calc', 'calculator', saved, 0), w('clock', 'clock', '2x2', 3)] }] };
    const shown = repaginatePanelLayout(normalizePanelLayout(stored, 'monitor', true), { gridCols: 8, pageRows: 4 });
    const placed = shown.pages.flatMap(p => p.widgets);
    expect(placed.map(o => o.id).sort()).toEqual(['calc', 'clock']);
    expect(placed.find(o => o.id === 'calc')?.size).toBe('4x2');
    for (const page of shown.pages) {
      const cells = page.widgets.flatMap(o => {
        const { cols, rows } = sizeToSpan(o.size);
        return Array.from({ length: cols * rows }, (_, i) => `${o.col + (i % cols)},${o.row + Math.floor(i / cols)}`);
      });
      expect(new Set(cells).size, page.id).toBe(cells.length);
    }
  });

  it('never draws a tile below 4x2 on a low grid, and leaves a narrow grid to the 4x2 path', () => {
    const calc = (size: PanelWidgetSize): PanelWidget => ({ id: 'c', type: 'calculator', size, col: 0, row: 0, config: {} });
    expect(shownWidget(calc('6x4'), { cols: 8, rows: 1 }).size).toBe('6x2');
    expect(shownWidget(calc('8x6'), { cols: 8, rows: 3 }).size).toBe('8x3');
    expect(shownWidget(calc('6x2'), { cols: 2, rows: 8 }).size).toBe('4x2');
    expect(shownWidget(calc('4x2'), { cols: 2, rows: 8 }).size).toBe('4x2');
    expect(shownWidget(calc('3x2'), { cols: 8, rows: 8 }).size).toBe('4x2');
  });

  it('is placed at the size it is drawn, so a grid lower than 2 rows refuses it as it does the 4x2', () => {
    const calc = (size: PanelWidgetSize): PanelWidget => ({ id: 'c', type: 'calculator', size, col: 0, row: 0, config: {} });
    expect(placedSize(calc('6x4'), { cols: 8, rows: 1 })).toBe('6x2');
    expect(placedSize(calc('8x2'), { cols: 3, rows: 4 })).toBe('4x2');
    const layout: PanelLayout = { layoutSchemaVersion: 2, surface: 'monitor', pages: [{ id: 'p', widgets: [calc('4x2')] }] };
    expect(tryResizeWidget(layout, 'c', '6x4', { gridCols: 8, pageRows: 1 } as PaginateCapacity, 4)).toBeNull();
  });
});

describe('calculator layout', () => {
  it('leaves 4x2 and 4x4 to their own layouts', () => {
    expect(adaptiveLayout('4x2')).toBeNull();
    expect(adaptiveLayout('4x4')).toBeNull();
  });

  it('fills whole rows with unique keys and keeps the essentials at every size', () => {
    for (const size of reachable) {
      const layout = adaptiveLayout(size);
      if (!layout) continue;
      expect(layout.keys.length % layout.cols, size).toBe(0);
      expect(new Set(layout.keys).size, size).toBe(layout.keys.length);
      expect(layout.keys, size).toEqual(expect.arrayContaining(ESSENTIAL));
    }
  });

  it('sets the display beside the keys when wide and above them otherwise', () => {
    for (const size of ['5x2', '6x2', '8x2', '6x3', '8x4'] as const) expect(adaptiveLayout(size)?.side, size).toBe(true);
    for (const size of ['4x3', '5x3', '4x8', '8x8'] as const) expect(adaptiveLayout(size)?.side, size).toBe(false);
  });

  it('drops the extra functions only at 4x3', () => {
    expect(adaptiveLayout('4x3')!.keys).not.toContain('sqrt');
    for (const size of ['5x2', '5x3', '4x5', '8x8'] as const) expect(adaptiveLayout(size)!.keys, size).toContain('sqrt');
  });
});
