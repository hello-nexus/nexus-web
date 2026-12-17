// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  BLANK_PAGE_ID,
  appendWidget,
  canAppendWidget,
  dockWidget,
  moveDockToEdge,
  patchWidgetById,
  previewDrag,
  removeWidgetById,
  reorderPages,
  setPageIcon,
  tryResizeWidget,
  undockWidget,
} from './panelLayoutOps';
import {
  fitLayoutToPages,
  fitLayoutToSinglePage,
  reflowLayoutToPages,
  repaginatePanelLayout,
} from './paginate';
import { normalizePanelLayout } from './usePanelLayout';
import { sizeToSpan } from './grid';
import type { PanelLayout, PanelWidget, PanelWidgetSize } from '../types';

// LMK100-like 8x3 landscape grid.
const CAP_8X3 = { gridCols: 8, pageRows: 3 };
const CAP_4X4 = { gridCols: 4, pageRows: 4 };
const CAP_4X8 = { gridCols: 4, pageRows: 8 };

function w(id: string, type: string, size: PanelWidgetSize, col: number, row: number): PanelWidget {
  return { id, type, size, col, row, config: {} };
}

function layoutOf(pages: PanelWidget[][], docked?: PanelWidget): PanelLayout {
  return {
    layoutSchemaVersion: 2,
    surface: 'monitor',
    activePageId: 'p1',
    pages: pages.map((widgets, i) => ({ id: `p${i + 1}`, widgets })),
    ...(docked ? { docked } : {}),
  };
}

function overlaps(a: PanelWidget, b: PanelWidget): boolean {
  const sa = sizeToSpan(a.size);
  const sb = sizeToSpan(b.size);
  return a.col < b.col + sb.cols && b.col < a.col + sa.cols
    && a.row < b.row + sb.rows && b.row < a.row + sa.rows;
}

// The dock sits flush on an edge, and no page widget shares a row with it or overlaps another.
function expectDockClear(layout: PanelLayout, rows: number) {
  const dock = layout.docked!;
  const dockRows = sizeToSpan(dock.size).rows;
  expect([0, rows - dockRows]).toContain(dock.row);
  for (const page of layout.pages) {
    page.widgets.forEach((pw, i) => {
      const bottom = pw.row + sizeToSpan(pw.size).rows;
      expect(pw.row, pw.id).toBeGreaterThanOrEqual(0);
      expect(bottom, pw.id).toBeLessThanOrEqual(rows);
      expect(bottom <= dock.row || pw.row >= dock.row + dockRows, `${page.id}/${pw.id} is in the dock's rows`).toBe(true);
      for (const other of page.widgets.slice(i + 1)) expect(overlaps(pw, other), `${pw.id} overlaps ${other.id}`).toBe(false);
    });
  }
}

function docked(res: ReturnType<typeof dockWidget>): PanelLayout {
  if (!res.ok) throw new Error(`refused: ${res.refusal.reason}`);
  return res.layout;
}

describe('panel docking & page operations', () => {
  it('docks on the nearer edge, keeps the column, and reserves the full rows on every page', () => {
    const base = layoutOf([
      [w('deck', 'deck', '4x1', 2, 2), w('mon', 'monitoring', '4x2', 0, 0)],
      [w('media', 'media', '2x2', 0, 0), w('side', 'clock', '2x1', 6, 2)],
    ]);
    const next = docked(dockWidget(base, 'deck', CAP_8X3));
    expect(next.docked).toMatchObject({ id: 'deck', col: 2, row: 2 });
    expect(next.pages[0].widgets.map(x => x.id)).toEqual(['mon']);
    // Beside the dock, in its row: moved up although no cell overlapped.
    expect(next.pages[1].widgets.find(x => x.id === 'side')!.row).toBeLessThan(2);
    expectDockClear(next, 3);

    let cur = next;
    for (let i = 0; i < 6; i++) cur = appendWidget(cur, w(`extra-${i}`, 'weather', '2x2', 0, 0), CAP_8X3, { preferredPageId: 'p2' });
    expect(cur.pages.length).toBeGreaterThanOrEqual(3);
    expectDockClear(cur, 3);
  });

  it('docks at the top from the upper half and at the bottom from the middle', () => {
    const cap = { gridCols: 4, pageRows: 16 };
    expect(docked(dockWidget(layoutOf([[w('a', 'deck', '2x2', 1, 5)]]), 'a', cap)).docked).toMatchObject({ col: 1, row: 0 });
    expect(docked(dockWidget(layoutOf([[w('a', 'deck', '2x2', 1, 7)]]), 'a', cap)).docked).toMatchObject({ col: 1, row: 14 });
  });

  it('leaves any widget but the Deck where it is', () => {
    const base = layoutOf([[w('calc', 'calculator', '4x2', 0, 0)]]);
    expect(docked(dockWidget(base, 'calc', CAP_4X8))).toBe(base);
  });

  it('refuses a second docked widget', () => {
    const base = layoutOf([[w('a', 'deck', '2x2', 0, 2)]], w('deck', 'deck', '4x1', 0, 0));
    expect(dockWidget(base, 'a', CAP_4X8)).toEqual({ ok: false, refusal: { reason: 'taken' } });
    expect(docked(dockWidget(base, 'deck', CAP_4X8))).toBe(base);
  });

  it('refuses a size that leaves no room for page widgets', () => {
    expect(dockWidget(layoutOf([[w('a', 'deck', '2x2', 0, 0)]]), 'a', CAP_8X3)).toEqual({ ok: false, refusal: { reason: 'noRoom' } });
    expect(tryResizeWidget(layoutOf([[]], w('deck', 'deck', '4x1', 0, 2)), 'deck', '4x2', CAP_8X3)).toBeNull();
  });

  it('refuses when a page cannot hold its displaced widgets, naming the page and widget', () => {
    const base = layoutOf([
      [w('toDock', 'deck', '2x2', 0, 0)],
      [w('b1', 'media', '2x2', 0, 0), w('b2', 'volume', '2x2', 2, 0), w('b3', 'lighting', '2x2', 0, 2), w('b4', 'cooling', '2x2', 2, 2)],
    ]);
    base.pages[1].label = 'Media';
    const before = structuredClone(base);
    expect(dockWidget(base, 'toDock', CAP_4X4)).toEqual({
      ok: false,
      refusal: { reason: 'conflict', pageId: 'p2', pageIndex: 1, pageLabel: 'Media', widgetType: 'media' },
    });
    expect(base).toEqual(before);
  });

  it('keeps a page alive when its only widget is docked', () => {
    const next = docked(dockWidget(layoutOf([[w('a', 'clock', '2x2', 0, 0)], [w('solo', 'deck', '4x1', 0, 2)]]), 'solo', CAP_8X3));
    expect(next.pages.map(p => p.id)).toEqual(['p1', 'p2']);
  });

  it('switches edge without rearranging even a full page, and back again', () => {
    const base = layoutOf([
      [w('a', 'monitoring', '4x2', 0, 0), w('b', 'cooling', '2x2', 4, 0), w('c', 'displays', '2x2', 6, 0)],
    ], w('deck', 'deck', '4x1', 3, 2));
    const top = docked(moveDockToEdge(base, 'top', CAP_8X3));
    expect(top.docked).toMatchObject({ col: 3, row: 0 });
    expect(top.pages[0].widgets.map(x => [x.id, x.col, x.row])).toEqual([['a', 0, 1], ['b', 4, 1], ['c', 6, 1]]);
    expect(docked(moveDockToEdge(top, 'bottom', CAP_8X3))).toEqual(base);
  });

  it('drags the dock along its edge or to the other one, never to the middle', () => {
    const base = layoutOf([[w('clk', 'clock', '2x2', 0, 0)]], w('deck', 'deck', '4x1', 2, 2));
    for (const [col, row, at] of [[4, 2, 2], [4, 1, 2], [0, 0, 0]]) {
      const next = previewDrag(base, 'deck', 'p1', col, row, CAP_8X3)!;
      expect(next.docked).toMatchObject({ col, row: at });
      expectDockClear(next, 3);
    }
    expect(previewDrag(base, 'deck', 'p1', 2, 1, CAP_8X3)).toBe(base);
  });

  it('keeps page widgets out of the dock rows on drag, resize and add', () => {
    const base = layoutOf([[w('clk', 'clock', '2x2', 0, 4)]], w('deck', 'deck', '4x1', 0, 7));
    expect(previewDrag(base, 'clk', 'p1', 2, 6, CAP_4X8)).toBeNull();
    expect(previewDrag(base, 'clk', 'p1', 2, 5, CAP_4X8)!.pages[0].widgets[0]).toMatchObject({ col: 2, row: 5 });
    // Growing in place slides up instead of into the dock.
    const grown = tryResizeWidget(base, 'clk', '4x4', CAP_4X8, 10)!;
    expect(grown.pages[0].widgets[0]).toMatchObject({ size: '4x4', row: 3 });
    const strip = layoutOf([[]], w('deck', 'deck', '4x1', 0, 3));
    expect(canAppendWidget(strip, '4x4', CAP_4X4)).toBe(false);
    expect(canAppendWidget(strip, '4x2', CAP_4X4)).toBe(true);
  });

  it('resizes the dock on its edge and refuses a corner that leaves it', () => {
    const base = layoutOf([[w('a', 'clock', '2x2', 0, 0), w('b', 'weather', '2x2', 2, 5)]], w('deck', 'deck', '4x1', 0, 7));
    const grown = tryResizeWidget(base, 'deck', '4x2', CAP_4X8, 10)!;
    expect(grown.docked).toMatchObject({ size: '4x2', row: 6 });
    expectDockClear(grown, 8);
    expect(tryResizeWidget(base, 'deck', '4x2', CAP_4X8, 1, { col: 0, row: 6 })?.docked?.row).toBe(6);
    expect(tryResizeWidget(grown, 'deck', '4x1', CAP_4X8, 1, { col: 0, row: 6 })).toBeNull();
  });

  it('patches and removes the docked widget', () => {
    const base = layoutOf([[w('a', 'clock', '2x2', 0, 0)]], w('deck', 'deck', '4x1', 2, 2));
    expect(patchWidgetById(base, 'deck', x => ({ ...x, config: { foo: 'bar' } }), CAP_8X3).docked?.config).toEqual({ foo: 'bar' });
    expect(removeWidgetById(base, 'deck', CAP_8X3).docked).toBeUndefined();
  });

  it('undocks into its own cells on the viewed page, or on a new page from the blank one', () => {
    const base = layoutOf([[w('a', 'monitoring', '4x2', 0, 0)], [w('b', 'media', '2x2', 0, 0)]], w('deck', 'deck', '4x1', 2, 2));
    const next = undockWidget(base, 'p2');
    expect(next.docked).toBeUndefined();
    expect(next.pages[0]).toBe(base.pages[0]);
    expect(next.pages[1].widgets.find(x => x.id === 'deck')).toMatchObject({ col: 2, row: 2 });

    const fresh = undockWidget(base, BLANK_PAGE_ID);
    expect(fresh.pages[2].widgets.map(x => x.id)).toEqual(['deck']);
    expect(fresh.activePageId).toBe(fresh.pages[2].id);
  });

  it('keeps the dock on its edge when the grid changes', () => {
    const base = layoutOf([[w('a', 'clock', '2x2', 0, 0), w('b', 'weather', '2x2', 2, 0)]], w('deck', 'deck', '4x1', 4, 2));
    for (const layout of [
      repaginatePanelLayout(base, CAP_4X8),
      reflowLayoutToPages(base, CAP_4X8, 10).layout,
      fitLayoutToPages(base, CAP_4X8, 10).layout,
      fitLayoutToSinglePage(base, CAP_4X8).layout,
    ]) {
      expect(layout.docked).toMatchObject({ col: 0, row: 7 });
      expectDockClear(layout, 8);
      expect(repaginatePanelLayout(layout, CAP_4X8)).toBe(layout);
    }
    expect(repaginatePanelLayout(base, CAP_8X3)).toBe(base);
  });

  it('repaginates page widgets out of the dock rows', () => {
    const base = layoutOf([[w('a', 'clock', '2x2', 0, 0), w('b', 'weather', '2x2', 0, 2)], [w('lone', 'media', '2x2', 2, 2)]], w('deck', 'deck', '4x1', 0, 3));
    const next = repaginatePanelLayout(base, CAP_4X4);
    expectDockClear(next, 4);
    expect(next.pages.flatMap(p => p.widgets.map(x => x.id)).sort()).toEqual(['a', 'b', 'lone']);
  });

  it('puts the dock back on a page when the grid leaves no room beside it', () => {
    const base = layoutOf([[w('a', 'steam', '4x4', 0, 0)]], w('deck', 'deck', '4x1', 0, 7));
    const next = repaginatePanelLayout(base, CAP_4X4);
    expect(next.docked).toBeUndefined();
    expect(next.pages.flatMap(p => p.widgets.map(x => x.id)).sort()).toEqual(['a', 'deck']);
  });

  it('reorders pages preserving stable page IDs, icons, and activePageId', () => {
    let cur: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      activePageId: 'page-alpha',
      pages: [
        { id: 'page-alpha', label: 'Perf', widgets: [w('a', 'monitoring', '4x2', 0, 0)] },
        { id: 'page-beta', label: 'Home', widgets: [w('b', 'media', '2x2', 0, 0)] },
        { id: 'page-gamma', label: 'Calc', widgets: [w('c', 'calculator', '4x2', 0, 0)] },
      ],
    };

    cur = setPageIcon(cur, 'page-alpha', { kind: 'lucide', value: 'Gauge' });
    cur = setPageIcon(cur, 'page-beta', { kind: 'lucide', value: 'Home' });
    cur = setPageIcon(cur, 'page-gamma', { kind: 'lucide', value: 'Calculator' });

    const reordered = reorderPages(cur, 0, 2);
    expect(reordered.pages.map(p => p.id)).toEqual(['page-beta', 'page-gamma', 'page-alpha']);
    expect(reordered.pages[2].icon).toEqual({ kind: 'lucide', value: 'Gauge' });
    expect(reordered.pages[2].label).toBe('Perf');
    // Stable activePageId stays pointing at page-alpha.
    expect(reordered.activePageId).toBe('page-alpha');

    // Clearing an icon omits the property.
    const cleared = setPageIcon(reordered, 'page-alpha', undefined);
    expect(cleared.pages[2].icon).toBeUndefined();
  });

  it('loads legacy layouts with no docked field or page icons completely unchanged', () => {
    const legacy: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      activePageId: 'p1',
      pages: [
        { id: 'p1', widgets: [w('a', 'clock', '2x2', 0, 0), w('b', 'weather', '2x2', 2, 0)] },
        { id: 'p2', widgets: [w('c', 'media', '2x2', 0, 0)] },
      ],
    };

    const normalized = normalizePanelLayout(legacy, 'monitor', true);
    expect(normalized.docked).toBeUndefined();
    expect(normalized.pages.map(p => p.id)).toEqual(['p1', 'p2']);
    expect(normalized.pages[0].icon).toBeUndefined();
    expect(normalized.pages[0].widgets).toEqual(legacy.pages[0].widgets);

    // Panels with nothing docked take the identity fast-path in repagination.
    expect(repaginatePanelLayout(normalized, CAP_8X3)).toBe(normalized);
  });

  it('drops docked widgets when normalizing onto a single-widget surface', () => {
    const withDock: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'lcd-round',
      pages: [{ id: 'p1', widgets: [w('a', 'clock', '2x2round', 0, 0)] }],
      docked: w('d', 'deck', '2x2', 0, 0),
    };
    const normalized = normalizePanelLayout(withDock, 'lcd-round', false);
    expect(normalized.docked).toBeUndefined();
  });
});
