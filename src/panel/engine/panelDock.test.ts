// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  BLANK_PAGE_ID,
  appendWidget,
  dockWidget,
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

function w(id: string, type: string, size: PanelWidgetSize, col: number, row: number): PanelWidget {
  return { id, type, size, col, row, config: {} };
}

function overlaps(a: PanelWidget, b: PanelWidget): boolean {
  const sa = sizeToSpan(a.size);
  const sb = sizeToSpan(b.size);
  return a.col < b.col + sb.cols && b.col < a.col + sa.cols
    && a.row < b.row + sb.rows && b.row < a.row + sa.rows;
}

function expectNoDockOverlap(layout: PanelLayout) {
  const docked = layout.docked ?? [];
  for (let i = 0; i < docked.length; i++) {
    for (let j = i + 1; j < docked.length; j++) {
      expect(overlaps(docked[i], docked[j]), `docked ${docked[i].id} overlaps ${docked[j].id}`).toBe(false);
    }
  }
  for (const page of layout.pages) {
    for (const pw of page.widgets) {
      for (const dw of docked) {
        expect(overlaps(pw, dw), `page ${page.id} widget ${pw.id} overlaps docked ${dw.id}`).toBe(false);
      }
    }
  }
}

describe('panel docking & page operations', () => {
  it('docks a widget of any type and reserves its cells on all pages including newly added pages', () => {
    const base: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      activePageId: 'p1',
      pages: [
        { id: 'p1', widgets: [w('mon', 'monitoring', '4x2', 0, 0), w('deck', 'deck', '4x1', 2, 2)] },
        { id: 'p2', widgets: [w('media', 'media', '2x2', 0, 0)] },
      ],
    };

    const res = dockWidget(base, 'deck', CAP_8X3);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.layout.docked).toHaveLength(1);
    expect(res.layout.docked![0]).toMatchObject({ id: 'deck', col: 2, row: 2, size: '4x1' });
    expect(res.layout.pages[0].widgets.map(x => x.id)).toEqual(['mon']);
    expectNoDockOverlap(res.layout);

    // Fill page 2 and spill onto a brand-new page 3: neither may touch (2..5, row 2).
    let cur = res.layout;
    for (let i = 0; i < 6; i++) {
      cur = appendWidget(cur, w(`extra-${i}`, 'weather', '2x2', 0, 0), CAP_8X3, { preferredPageId: 'p2' });
    }
    expect(cur.pages.length).toBeGreaterThanOrEqual(3);
    expectNoDockOverlap(cur);
  });

  it('keeps a page alive when its only widget is docked', () => {
    const base: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      activePageId: 'p2',
      pages: [
        { id: 'p1', widgets: [w('a', 'clock', '2x2', 0, 0)] },
        { id: 'p2', widgets: [w('solo', 'weather', '2x2', 2, 0)] },
      ],
    };
    const res = dockWidget(base, 'solo', CAP_8X3);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.layout.pages).toHaveLength(2);
    expect(res.layout.pages[1].id).toBe('p2');
    expect(res.layout.docked?.map(x => x.id)).toEqual(['solo']);
  });

  it('moves a conflicting widget on another page to free space on that same page when docking', () => {
    const base: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      activePageId: 'p1',
      pages: [
        { id: 'p1', widgets: [w('deck', 'deck', '4x1', 2, 2)] },
        { id: 'p2', widgets: [w('blocker', 'clock', '2x1', 3, 2)] },
      ],
    };

    const res = dockWidget(base, 'deck', CAP_8X3);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.layout.docked?.map(x => x.id)).toEqual(['deck']);
    // Conflicting widget stays on p2 (never deleted, never overlaps the dock).
    expect(res.layout.pages[1].widgets.map(x => x.id)).toEqual(['blocker']);
    expectNoDockOverlap(res.layout);
  });

  it('refuses to dock without mutating or deleting anything when another page has no room to move a conflicting widget', () => {
    // 4x4 grid: p2 is completely packed with four 2x2 widgets; docking a 2x2 at (0,0) on p1 cannot relocate p2's blocker.
    const base: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'y70',
      activePageId: 'p1',
      pages: [
        { id: 'p1', widgets: [w('toDock', 'weather', '2x2', 0, 0)] },
        {
          id: 'p2',
          label: 'Media',
          widgets: [
            w('b1', 'media', '2x2', 0, 0),
            w('b2', 'volume', '2x2', 2, 0),
            w('b3', 'lighting', '2x2', 0, 2),
            w('b4', 'cooling', '2x2', 2, 2),
          ],
        },
      ],
    };

    const res = dockWidget(base, 'toDock', CAP_4X4);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.conflict).toMatchObject({
      pageId: 'p2',
      pageIndex: 1,
      pageLabel: 'Media',
      widgetId: 'b1',
      widgetType: 'media',
    });
    // Original layout is completely untouched.
    expect(base.docked).toBeUndefined();
    expect(base.pages[0].widgets.map(x => x.id)).toEqual(['toDock']);
    expect(base.pages[1].widgets).toHaveLength(4);
  });

  it('undocks onto the currently viewed page and omits docked when empty', () => {
    const base: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      activePageId: 'p2',
      pages: [
        { id: 'p1', widgets: [w('a', 'monitoring', '4x2', 0, 0)] },
        { id: 'p2', widgets: [w('b', 'media', '2x2', 0, 0)] },
      ],
      docked: [w('deck', 'deck', '4x1', 2, 2)],
    };

    const next = undockWidget(base, 'deck', 'p2', CAP_8X3);
    expect(next.docked).toBeUndefined();
    expect(next.pages[0].widgets.map(x => x.id)).toEqual(['a']);
    const placed = next.pages[1].widgets.find(x => x.id === 'deck');
    expect(placed).toMatchObject({ id: 'deck', col: 2, row: 2 });
  });

  it('undocks onto a newly materialized page when viewing the trailing blank page', () => {
    const base: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      activePageId: BLANK_PAGE_ID,
      pages: [{ id: 'p1', widgets: [w('a', 'clock', '2x2', 0, 0)] }],
      docked: [w('deck', 'deck', '4x1', 2, 2)],
    };

    const next = undockWidget(base, 'deck', BLANK_PAGE_ID, CAP_8X3);
    expect(next.docked).toBeUndefined();
    expect(next.pages).toHaveLength(2);
    expect(next.pages[1].widgets.map(x => x.id)).toEqual(['deck']);
    expect(next.activePageId).toBe(next.pages[1].id);
  });

  it('blocks dragging or resizing a page widget into docked cells and allows dragging/resizing a docked widget', () => {
    const base: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      activePageId: 'p1',
      pages: [
        { id: 'p1', widgets: [w('clk', 'clock', '2x1', 0, 0)] },
        { id: 'p2', widgets: [w('med', 'media', '2x2', 0, 0)] },
      ],
      docked: [w('deck', 'deck', '4x1', 2, 2)],
    };

    // Dropping page widget onto docked cells (2,2) must be rejected.
    expect(previewDrag(base, 'clk', 'p1', 2, 2, CAP_8X3)).toBeNull();
    // Dropping page widget onto free cells (4,0) succeeds.
    const movedPageWidget = previewDrag(base, 'clk', 'p1', 4, 0, CAP_8X3);
    expect(movedPageWidget?.pages[0].widgets[0]).toMatchObject({ id: 'clk', col: 4, row: 0 });

    // Dragging docked widget onto occupied cell (0,0) relocates movable widgets on each page.
    const movedOverOccupied = previewDrag(base, 'deck', 'p1', 0, 0, CAP_8X3);
    expect(movedOverOccupied?.docked?.[0]).toMatchObject({ id: 'deck', col: 0, row: 0 });
    expectNoDockOverlap(movedOverOccupied!);
    // Dragging docked widget onto free cells (4,2) keeps other widgets in place.
    const movedDock = previewDrag(base, 'deck', 'p1', 4, 2, CAP_8X3);
    expect(movedDock?.docked?.[0]).toMatchObject({ id: 'deck', col: 4, row: 2 });
    // Dragging docked widget where a displaced page widget has nowhere to fit is rejected.
    const blocked: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'y70',
      activePageId: 'p1',
      pages: [
        { id: 'p1', widgets: [w('wide', 'monitoring', '4x2', 0, 0)] },
      ],
      docked: [w('d', 'deck', '2x2', 0, 2)],
    };
    // Dropping d at (1,1) blocks both top and bottom 4x2 bands so wide cannot fit.
    expect(previewDrag(blocked, 'd', 'p1', 1, 1, CAP_4X4)).toBeNull();

    // Resizing a docked widget succeeds when every page can accommodate it.
    const resizedDock = tryResizeWidget(base, 'deck', '2x2', CAP_8X3);
    expect(resizedDock).not.toBeNull();
    expectNoDockOverlap(resizedDock!);

    // Resizing a page widget avoids docked cells.
    const resizedPage = tryResizeWidget(base, 'clk', '4x2', CAP_8X3);
    expect(resizedPage).not.toBeNull();
    expectNoDockOverlap(resizedPage!);

    // Patch and remove work on docked widgets too.
    const patched = patchWidgetById(base, 'deck', x => ({ ...x, config: { foo: 'bar' } }), CAP_8X3);
    expect(patched.docked?.[0].config).toEqual({ foo: 'bar' });
    const removed = removeWidgetById(base, 'deck', CAP_8X3);
    expect(removed.docked).toBeUndefined();
  });

  it('repaginates and reflows around docked cells without overlapping them', () => {
    const base: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'y70',
      pages: [
        { id: 'p1', widgets: [w('a', 'clock', '2x2', 0, 0), w('b', 'weather', '2x2', 0, 2)] },
      ],
      // Docked occupies row 2..3 col 0..1, overlapping b -> repagination/reflow must move b away.
      docked: [w('d', 'deck', '2x2', 0, 2)],
    };

    const repaginated = repaginatePanelLayout(base, CAP_4X4);
    expectNoDockOverlap(repaginated);

    const reflowed = reflowLayoutToPages(base, CAP_4X4, 10);
    expectNoDockOverlap(reflowed.layout);

    const fitted = fitLayoutToPages(base, CAP_4X4);
    expectNoDockOverlap(fitted.layout);

    const singleFitted = fitLayoutToSinglePage(base, CAP_4X4);
    expectNoDockOverlap(singleFitted.layout);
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
      docked: [w('d', 'deck', '2x2', 0, 0)],
    };
    const normalized = normalizePanelLayout(withDock, 'lcd-round', false);
    expect(normalized.docked).toBeUndefined();
  });
});
