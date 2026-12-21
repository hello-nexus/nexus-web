// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { APP_REGISTRY, keepsFreeformSpan, sizesForSurface } from '../registry';
import { snapLegacySize } from '../../engine/legacySize';
import { freeformSnapSpans, spanToSize } from '../../engine/freeformResize';
import { adaptiveLayout } from './calculatorLayout';

const { meta } = APP_REGISTRY.calculator;
const reachable = freeformSnapSpans(sizesForSurface(meta, 'monitor', true), { cols: 16, rows: 16 }, true, meta.freeformMinSide, meta.freeformMinCells).map(spanToSize);
const ESSENTIAL = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '+', '-', 'x', '/', '=', 'AC', 'DEL'];

describe('calculator sizes', () => {
  it('resizes to any span from 2x3 and 3x2 up, and never to 2x2', () => {
    expect(reachable).toEqual(expect.arrayContaining(['2x3', '3x2', '2x4', '4x2', '4x4', '6x2', '8x2', '7x5', '16x16']));
    expect(reachable).not.toContain('2x2');
    expect(reachable).toHaveLength(15 * 15 - 1);
  });

  it('keeps every reachable span on reload, and snaps a smaller one to a declared size', () => {
    for (const size of reachable) expect(snapLegacySize('calculator', size), size).toBe(size);
    for (const size of ['2x2', '4x1', '1x6'] as const) {
      expect(keepsFreeformSpan(meta, size), size).toBe(false);
      expect(meta.sizes, size).toContain(snapLegacySize('calculator', size));
    }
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
    for (const size of ['2x3', '3x2', '4x3', '5x3', '4x8', '8x8'] as const) expect(adaptiveLayout(size)?.side, size).toBe(false);
  });

  it('drops the extra functions first, then the history', () => {
    const drops = (size: Parameters<typeof adaptiveLayout>[0]) => [adaptiveLayout(size)!.keys.includes('sqrt'), adaptiveLayout(size)!.tape];
    expect(drops('5x2')).toEqual([true, true]);
    expect(drops('3x3')).toEqual([false, true]);
    expect(drops('2x3')).toEqual([false, false]);
    expect(drops('3x2')).toEqual([false, false]);
  });
});
