import { describe, expect, it } from 'vitest';
import {
  ARC_FAMILY,
  LMK100_FAMILY,
  ZMATRICES_LCD_FAMILY,
  ZMATRICES_MAX_E87_FAMILY,
  forcedGridOf,
  largeChromeGrid,
  panelExactGrid,
  panelLayoutDpi,
  panelLayoutSurface,
  panelShortSideSlots,
  panelWidgetSizeOptions,
  resolvePanelWidgetSize,
  surfaceAllowsPages,
  surfaceSupportsTouch,
  widgetSizeExactGrid,
  type PanelLayout,
  type PanelSurface,
  type PanelWidget,
} from '../types';
import {
  PANEL_WIDGET_PADDING_DEFAULT_PERCENT,
  PANEL_WIDGET_PADDING_MAX_PERCENT,
  panelGridCapacityForCanvas,
  panelWidgetPaddingRatio,
  snapDropCell,
} from './grid';
import { DEFAULT_SURFACE_DPI, MAX_PANEL_PAGES } from './panelGrid';
import { pageFitsGrid } from './paginate';
import { normalizePanelLayout } from './usePanelLayout';
import { fitLayoutForWidgetSize, widgetSizeCapacity } from './widgetSizeFit';
import { widgetSizeStops, widgetSizeTrackStops } from './widgetSizeStops';
import { readCellMetrics } from './panelLayoutHelpers';
import { getPanelGridSizingSettings, getSimulatedPanelGridCapacity } from '../../lib/panelSimulation';
import { SIMULATED_SCREEN_CATALOG } from '../../lib/simulatedScreenCatalog';

// Register built-in widgets so normalizePanelLayout resolves real widget metas.
import '../widgets/clock';
import '../widgets/monitoring';
import '../widgets/media';
import '../widgets/calendar';
import '../widgets/deck';
import '../widgets/lighting';

const E87_WIDTH = 1280;
const E87_HEIGHT = 440;
const E87_DPI = 218;

const PADDING_PERCENTS = [0, 50, PANEL_WIDGET_PADDING_DEFAULT_PERCENT, 150, PANEL_WIDGET_PADDING_MAX_PERCENT] as const;

describe('ZMatrices MAX E87 widget scale grids', () => {
  it('defaults to the Large single tile and offers 10x4, 8x3, 6x2, and Large single tile stops', () => {
    const options = panelWidgetSizeOptions('lcd-wide', ZMATRICES_MAX_E87_FAMILY)!;
    expect(options).toBeDefined();
    expect(options.default).toBe('large');
    expect(options.percentLabels?.[options.default]).toBe(200);

    const stops = widgetSizeStops(options);
    expect(stops.map(s => `${s.mode}:${s.percent}`)).toEqual([
      'large:200',
      'midlarge:150',
      'medium:100',
      'small:75',
    ]);

    const track = widgetSizeTrackStops(stops);
    expect(track.map(s => `${s.mode}:${s.percent}`)).toEqual([
      'small:75',
      'medium:100',
      'midlarge:150',
      'large:200',
    ]);
  });

  it.each([
    { stored: 'small', mode: 'small', expectedCols: 10, expectedRows: 4 },
    { stored: 'medium', mode: 'medium', expectedCols: 8, expectedRows: 3 },
    { stored: 'midlarge', mode: 'midlarge', expectedCols: 6, expectedRows: 2 },
  ] as const)(
    'produces exact $expectedColsx$expectedRows grid for stored=$stored across all padding settings and fills the 1280x440 glass',
    ({ stored, mode, expectedCols, expectedRows }) => {
      expect(resolvePanelWidgetSize('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored)).toBe(mode);
      const surface = panelLayoutSurface('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored);
      expect(surface).toBe('monitor');
      const exactGrid = panelExactGrid('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored);
      expect(exactGrid).toEqual({ columns: expectedCols, rows: expectedRows });
      const dpi = panelLayoutDpi('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored, E87_DPI, DEFAULT_SURFACE_DPI);

      for (const pct of PADDING_PERCENTS) {
        const cap = panelGridCapacityForCanvas(E87_WIDTH, E87_HEIGHT, {
          surface,
          dpi,
          exactGrid,
          paddingRatio: panelWidgetPaddingRatio(pct),
        });
        expect(cap.columns).toBe(expectedCols);
        expect(cap.rows).toBe(expectedRows);
        expect(cap.contentColumns).toBe(expectedCols);
        expect(cap.contentRows).toBe(expectedRows);
        expect(cap.cellSize).toBeGreaterThan(0);
        expect(cap.rowSize).toBeGreaterThan(0);
        expect(cap.contentScale).toBeGreaterThan(0);

        const totalW = cap.columns * cap.cellSize + (cap.columns - 1) * cap.gap + cap.padding * 2;
        const totalH = cap.rows * cap.rowSize + (cap.rows - 1) * cap.gap + cap.padding * 2;
        expect(totalW).toBeCloseTo(E87_WIDTH, 6);
        expect(totalH).toBeCloseTo(E87_HEIGHT, 6);
      }
    },
  );

  it('keeps an E87 record that never stored a size on the full-screen single tile', () => {
    for (const stored of [undefined, null] as const) {
      expect(resolvePanelWidgetSize('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored)).toBe('large');
      expect(panelLayoutSurface('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored)).toBe('lcd-wide');
      expect(panelExactGrid('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored)).toBeUndefined();
      expect(panelShortSideSlots('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored, 4)).toBeUndefined();
      expect(forcedGridOf(panelShortSideSlots('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored, 4), true, panelExactGrid('lcd-wide', ZMATRICES_MAX_E87_FAMILY, stored))).toBeUndefined();
    }
  });

  it('keeps Large as the full-screen lcd-wide single tile', () => {
    expect(resolvePanelWidgetSize('lcd-wide', ZMATRICES_MAX_E87_FAMILY, 'large')).toBe('large');
    expect(panelLayoutSurface('lcd-wide', ZMATRICES_MAX_E87_FAMILY, 'large')).toBe('lcd-wide');
    expect(panelExactGrid('lcd-wide', ZMATRICES_MAX_E87_FAMILY, 'large')).toBeUndefined();
    const cap = panelGridCapacityForCanvas(E87_WIDTH, E87_HEIGHT, {
      surface: 'lcd-wide',
      dpi: E87_DPI,
      paddingRatio: panelWidgetPaddingRatio(PANEL_WIDGET_PADDING_DEFAULT_PERCENT),
    });
    expect(cap.columns).toBe(4);
    expect(cap.rows).toBe(2);
    expect(cap.gap).toBe(0);
    expect(cap.padding).toBe(0);
  });

  it('transposes exact grids on a rotated portrait canvas (440x1280) with matching gap and contentScale', () => {
    const ratio = panelWidgetPaddingRatio(PANEL_WIDGET_PADDING_DEFAULT_PERCENT);
    for (const [mode, cols, rows] of [['small', 10, 4], ['medium', 8, 3], ['midlarge', 6, 2]] as const) {
      const exactGrid = panelExactGrid('lcd-wide', ZMATRICES_MAX_E87_FAMILY, mode);
      const land = panelGridCapacityForCanvas(E87_WIDTH, E87_HEIGHT, { surface: 'monitor', dpi: E87_DPI, exactGrid, paddingRatio: ratio });
      const port = panelGridCapacityForCanvas(E87_HEIGHT, E87_WIDTH, { surface: 'monitor', dpi: E87_DPI, exactGrid, paddingRatio: ratio });
      expect(port.columns).toBe(rows);
      expect(port.rows).toBe(cols);
      expect(port.gap).toBeCloseTo(land.gap, 6);
      expect(port.contentScale).toBeCloseTo(land.contentScale, 6);
    }
  });

  it('keeps chrome sizing on the physical-density grid and keeps touch/paging enabled', () => {
    expect(largeChromeGrid('lcd-wide', ZMATRICES_MAX_E87_FAMILY, E87_DPI, DEFAULT_SURFACE_DPI, 4)).toEqual({
      surface: 'monitor',
      shortSideSlots: undefined,
      dpi: E87_DPI,
    });
    expect(surfaceSupportsTouch('lcd-wide', true)).toBe(true);
    expect(surfaceAllowsPages('monitor', true, false, false)).toBe(true);
  });
  it('gives iBUYPOWER LMK100 the MAX E87 10x4, 8x3, 6x2, and Large single tile stops with the 100% 8x3 grid as its default', () => {
    const options = panelWidgetSizeOptions('lcd-wide', LMK100_FAMILY)!;
    expect(options).toBeDefined();
    expect(options.default).toBe('medium');
    expect(options.percentLabels?.[options.default]).toBe(100);
    expect(widgetSizeStops(options).map(s => `${s.mode}:${s.percent}`)).toEqual([
      'large:200',
      'midlarge:150',
      'medium:100',
      'small:75',
    ]);
    for (const [stored, expectedCols, expectedRows] of [
      ['small', 10, 4],
      ['medium', 8, 3],
      ['midlarge', 6, 2],
    ] as const) {
      const cap = panelGridCapacityForCanvas(E87_WIDTH, E87_HEIGHT, {
        surface: panelLayoutSurface('lcd-wide', LMK100_FAMILY, stored),
        dpi: panelLayoutDpi('lcd-wide', LMK100_FAMILY, stored, E87_DPI, DEFAULT_SURFACE_DPI),
        exactGrid: panelExactGrid('lcd-wide', LMK100_FAMILY, stored),
        paddingRatio: panelWidgetPaddingRatio(PANEL_WIDGET_PADDING_DEFAULT_PERCENT),
      });
      expect([cap.columns, cap.rows]).toEqual([expectedCols, expectedRows]);
    }
    expect(panelLayoutSurface('lcd-wide', LMK100_FAMILY, 'large')).toBe('lcd-wide');
    expect(panelExactGrid('lcd-wide', LMK100_FAMILY, 'large')).toBeUndefined();
    expect(resolvePanelWidgetSize('lcd-wide', LMK100_FAMILY, undefined)).toBe('medium');
    expect(panelLayoutSurface('lcd-wide', LMK100_FAMILY, undefined)).toBe('monitor');
    expect(panelExactGrid('lcd-wide', LMK100_FAMILY, undefined)).toEqual(panelExactGrid('lcd-wide', LMK100_FAMILY, 'medium'));
    expect(largeChromeGrid('lcd-wide', LMK100_FAMILY, E87_DPI, DEFAULT_SURFACE_DPI, 4)).toEqual({
      surface: 'monitor',
      shortSideSlots: undefined,
      dpi: E87_DPI,
    });
  });

  it('reports the single-tile default grid for the simulated E87 preset', () => {
    const e87 = SIMULATED_SCREEN_CATALOG.find(s => s.id === ZMATRICES_MAX_E87_FAMILY)!;
    const cap = getSimulatedPanelGridCapacity(e87);
    const tile = panelGridCapacityForCanvas(e87.width, e87.height, { surface: e87.surface, dpi: e87.dpi, sizing: getPanelGridSizingSettings() });
    expect(cap.columns).toBe(tile.columns);
    expect(cap.rows).toBe(tile.rows);
  });
});

describe('ZMatrices MAX E87 layout preservation and reflow across sizes', () => {
  const widget = (id: string, type: string, size: PanelWidget['size'], col: number, row: number): PanelWidget => ({
    id,
    type,
    size,
    col,
    row,
  });

  const switchE87Size = (layout: PanelLayout, toMode: 'small' | 'medium' | 'midlarge') => {
    const options = panelWidgetSizeOptions('lcd-wide', ZMATRICES_MAX_E87_FAMILY)!;
    const targetSurface = options.layoutSurface[toMode]!;
    const targetExact = widgetSizeExactGrid(options, toMode);
    const forced = forcedGridOf(undefined, true, targetExact);
    const normalized = normalizePanelLayout(layout, targetSurface, true, forced, false, false);
    const capacity = widgetSizeCapacity(
      targetSurface,
      { width: E87_WIDTH, height: E87_HEIGHT },
      1,
      E87_DPI,
      panelWidgetPaddingRatio(PANEL_WIDGET_PADDING_DEFAULT_PERCENT),
      undefined,
      targetExact,
    )!;
    return {
      capacity,
      ...fitLayoutForWidgetSize(normalized, capacity, 'pages', MAX_PANEL_PAGES),
    };
  };

  it('preserves and reflows every widget from an old 10x4 layout through 8x3 and 6x2 without losing any', () => {
    const initial: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      pages: [{
        id: 'p1',
        widgets: [
          widget('w-clock', 'clock', '4x2', 0, 0),
          widget('w-mon', 'monitoring', '2x2', 4, 0),
          widget('w-cal', 'calendar', '2x2', 0, 2),
          widget('w-deck', 'deck', '4x1', 2, 2),
          widget('w-light', 'lighting', '4x4', 6, 0),
        ],
      }, {
        id: 'p2',
        widgets: [
          widget('w-media', 'media', '4x2', 0, 0),
        ],
      }],
    };
    for (const page of initial.pages) {
      expect(pageFitsGrid(page.widgets, 10, 4)).toBe(true);
    }
    const originalIds = initial.pages.flatMap(p => p.widgets.map(w => w.id)).sort();

    // 10x4 -> 8x3: 4x4 lighting snaps to 4x2; overflow spills to following page, nothing dropped.
    const at8x3 = switchE87Size(initial, 'medium');
    expect(at8x3.capacity).toEqual({ gridCols: 8, pageRows: 3 });
    expect(at8x3.dropped).toEqual([]);
    const ids8x3 = at8x3.layout.pages.flatMap(p => p.widgets.map(w => w.id)).sort();
    expect(ids8x3).toEqual(originalIds);
    for (const page of at8x3.layout.pages) {
      expect(pageFitsGrid(page.widgets, 8, 3)).toBe(true);
    }

    // 8x3 -> 6x2: reflows onto additional pages, nothing dropped, every page fits 6x2.
    const at6x2 = switchE87Size(at8x3.layout, 'midlarge');
    expect(at6x2.capacity).toEqual({ gridCols: 6, pageRows: 2 });
    expect(at6x2.dropped).toEqual([]);
    const ids6x2 = at6x2.layout.pages.flatMap(p => p.widgets.map(w => w.id)).sort();
    expect(ids6x2).toEqual(originalIds);
    for (const page of at6x2.layout.pages) {
      expect(pageFitsGrid(page.widgets, 6, 2)).toBe(true);
    }

    // 6x2 -> 10x4: every widget survives the round-trip and fits 10x4.
    const backTo10x4 = switchE87Size(at6x2.layout, 'small');
    expect(backTo10x4.capacity).toEqual({ gridCols: 10, pageRows: 4 });
    expect(backTo10x4.dropped).toEqual([]);
    const idsBack = backTo10x4.layout.pages.flatMap(p => p.widgets.map(w => w.id)).sort();
    expect(idsBack).toEqual(originalIds);
    for (const page of backTo10x4.layout.pages) {
      expect(pageFitsGrid(page.widgets, 10, 4)).toBe(true);
    }
  });

  it('keeps an unsaved-size E87 single tile intact when the user picks 8x3', () => {
    const legacyTile: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'lcd-wide',
      pages: [{ id: 'p1', widgets: [widget('w-clock', 'clock', '4x2', 0, 0)] }],
    };
    const atDefault = switchE87Size(legacyTile, 'medium');
    expect(atDefault.dropped).toEqual([]);
    expect(atDefault.layout.pages[0].widgets).toEqual([widget('w-clock', 'clock', '4x2', 0, 0)]);
    expect(pageFitsGrid(atDefault.layout.pages[0].widgets, 8, 3)).toBe(true);
  });
});

describe('other families stay completely unchanged', () => {
  it('leaves Glacier Matrix (zmatrices-lcd) and Arc on their original Large/Small pair with no exactGrid', () => {
    for (const family of [ZMATRICES_LCD_FAMILY, ARC_FAMILY]) {
      const options = panelWidgetSizeOptions('lcd-wide', family)!;
      expect(options.default).toBe('large');
      expect(options.exactGrid).toBeUndefined();
      expect(widgetSizeStops(options).map(s => `${s.mode}:${s.percent}`)).toEqual(['large:100', 'small:50']);
      expect(panelExactGrid('lcd-wide', family, 'small')).toBeUndefined();
      expect(panelExactGrid('lcd-wide', family, 'large')).toBeUndefined();
    }
  });

  it('gives no other device family an exactGrid', () => {
    const others: Array<[PanelSurface, string | undefined]> = [
      ['y70', undefined],
      ['q60', undefined],
      ['monitor', undefined],
      ['monitor', 'icue-link-lcd5'],
      ['monitor', 'lianli-screen88'],
      ['monitor', 'horizon'],
      ['monitor', 'hyte-y60'],
      ['lcd-square', 'asus-glacial-lcd'],
      ['lcd-wide', 'lianli-hydroshift2-curve'],
    ];
    for (const [surface, family] of others) {
      const options = panelWidgetSizeOptions(surface, family)!;
      expect(options.exactGrid).toBeUndefined();
      expect(panelShortSideSlots(surface, family, options.default, 4)).toBe(
        options.shortSideSlots?.[options.default] ?? undefined,
      );
    }
  });
});

describe('touch hit-testing matches the new E87 cell geometry', () => {
  it.each([
    { mode: 'small' as const, cols: 10, rows: 4 },
    { mode: 'medium' as const, cols: 8, rows: 3 },
    { mode: 'midlarge' as const, cols: 6, rows: 2 },
  ])('maps every cell center on $colsx$rows ($mode) to its exact (col, row) and reads DOM cell metrics accurately', ({ mode, cols, rows }) => {
    const exactGrid = panelExactGrid('lcd-wide', ZMATRICES_MAX_E87_FAMILY, mode)!;
    const cap = panelGridCapacityForCanvas(E87_WIDTH, E87_HEIGHT, {
      surface: 'monitor',
      dpi: E87_DPI,
      exactGrid,
      paddingRatio: panelWidgetPaddingRatio(PANEL_WIDGET_PADDING_DEFAULT_PERCENT),
    });

    // Verify every single cell (including the 3rd row on 8x3) maps back to itself via snapDropCell.
    const strideX = cap.cellSize + cap.gap;
    const strideY = cap.rowSize + cap.gap;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const localX = c * strideX;
        const localY = r * strideY;
        const snapped = snapDropCell(localX / strideX, localY / strideY, { cols: 1, rows: 1 }, { cols, rows });
        expect(snapped).toEqual({ col: c, row: r });
      }
    }

    // Verify 2x2 drop clamping on 8x3 allows row 0 and row 1 (never out-of-bounds row 2).
    const bottomDrop = snapDropCell(0, rows - 1, { cols: 2, rows: 2 }, { cols, rows });
    expect(bottomDrop).toEqual({ col: 0, row: rows - 2 });

    // Verify readCellMetrics backs out the exact cellSize and rowSize from a rendered 2x2 tile on this grid.
    const root = document.createElement('div');
    root.style.setProperty('--panel-gap', `${cap.gap}px`);
    const sample = document.createElement('div');
    sample.setAttribute('data-panel-widget-id', 'w1');
    sample.setAttribute('data-panel-cell-col-span', '2');
    sample.setAttribute('data-panel-cell-row-span', '2');
    Object.defineProperty(sample, 'offsetWidth', { value: 2 * cap.cellSize + cap.gap });
    Object.defineProperty(sample, 'offsetHeight', { value: 2 * cap.rowSize + cap.gap });
    root.appendChild(sample);
    document.body.appendChild(root);
    try {
      const metrics = readCellMetrics(root);
      expect(metrics).not.toBeNull();
      expect(metrics!.cellSize).toBeCloseTo(cap.cellSize, 4);
      expect(metrics!.rowSize).toBeCloseTo(cap.rowSize, 4);
      expect(metrics!.gap).toBeCloseTo(cap.gap, 4);
    } finally {
      root.remove();
    }
  });
});
