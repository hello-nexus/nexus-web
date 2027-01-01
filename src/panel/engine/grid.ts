import {
  isSingleWidgetSurface,
  normalizePanelWidgetSize,
  parseWidgetSizeSpan,
  type ExactGrid,
  type PanelSurface,
  type PanelWidgetSize,
  singleWidgetSurfaceSize,
  surfaceScalesContentToShortSide,
} from '../types';

// Grid is 4 columns wide on the short axis by default. Phone landscape keeps
// that short-axis capacity as rows and derives columns from the wider axis.
export const PANEL_GRID_COLS = 4;
export const PANEL_LARGE_GRID_COLS = 8;
export const PANEL_Q60_GRID_COLS = 2;
export const PANEL_Q60_GRID_ROWS = 4;
// Y70: fixed cell count along the long axis in either orientation, with the
// short axis carrying the columnsForPhysicalSize slot count - capacity is
// identical across a rotation, so repacking never drops or clips a widget.
// A canvas-derived count drifts with the panel model (~14 at native 682x2560);
// pinning it keeps placement stable and paginates overflow to the next page
// instead of restacking the grid.
export const PANEL_Y70_LONG_AXIS_CELLS = 16;
export const PANEL_GRID_GAP = 8;
export const PANEL_GRID_PREVIEW_PADDING = 8;
export const DEFAULT_PANEL_GRID_SHORT_SIDE_JUMP_INCHES = 4;
// Past the jump, the short axis keeps about one slot per this many inches.
export const PANEL_GRID_CELL_INCHES = 1;

// The Theme "Widget padding" control is a percent slider. Gap and page padding
// are both solved as a fraction of the resolved cell size (resolvePanelSpacing),
// so the inset reads as the same proportion of a widget on every device
// instead of a flat px value that reads thicker on a small cell and thinner
// on a large one. This constant is the ratio at the stock padding; tune it to change the
// slider's entire range proportionally.
export const PANEL_WIDGET_PADDING_MAX_RATIO = 0.09;
// The slider's stock value. Widget content and the touch chrome render at the
// scale the STOCK padding gives whatever the slider says: moving it changes
// the gaps and page inset only, never text size (see panelGridCapacityForCanvas).
export const PANEL_WIDGET_PADDING_DEFAULT_PERCENT = 100;

export const PANEL_WIDGET_PADDING_MAX_PERCENT = 200;

function clampPaddingPercent(percent: number): number {
  return Math.min(PANEL_WIDGET_PADDING_MAX_PERCENT, Math.max(0, percent));
}

export function panelWidgetPaddingRatio(percent: number): number {
  return (clampPaddingPercent(percent) / 100) * PANEL_WIDGET_PADDING_MAX_RATIO;
}

// Multiplies every card radius (--panel-radius-factor): 1 at the stock padding, 0 flush.
export function panelWidgetRadiusFactor(percent: number): number {
  return clampPaddingPercent(percent) / 100;
}

export interface PanelGridCapacity {
  columns: number;
  rows: number;
  cellSize: number;
  rowSize: number;
  contentScale: number;
  gap: number;
  padding: number;
  // The gap and the column/row counts at the STOCK padding, the spacing
  // contentScale was solved at. The immersive overlay renders from these so
  // immersive views read identically at every slider value: the live counts
  // can cross an even boundary on a free axis (the long axis of a phone or
  // monitor) when the gap changes.
  contentGap: number;
  contentColumns: number;
  contentRows: number;
}

export interface GridSpan { cols: number; rows: number; }

export interface PanelGridSizing {
  shortSideJumpAtInches?: number;
}

export interface PanelSpacing {
  gap: number;
  padding: number;
  cellSize: number;
}

type PanelInset = Pick<PanelSpacing, 'gap' | 'padding'>;
type PanelGridGeometry = Pick<PanelGridCapacity, 'columns' | 'rows' | 'cellSize' | 'rowSize' | 'gap' | 'padding'>;

// Solves gap = padding = ratio * cellSize directly from the extent and cell
// count, avoiding the circular CSS dependency a var()-chain formula would hit
// (gap needs cellSize, cellSize needs gap). `extent = count * cellSize +
// (count + 1) * gap` (the (count - 1) internal gaps plus 2 outer paddings)
// substituted with gap = ratio * cellSize solves to this closed form directly
// - no iteration.
export function resolvePanelSpacing(extent: number, count: number, ratio: number): PanelSpacing {
  const safeExtent = Math.max(1, extent);
  const safeCount = Math.max(1, count);
  const safeRatio = Math.max(0, ratio);
  const cellSize = safeExtent / (safeCount + safeRatio * (safeCount + 1));
  const gap = safeRatio * cellSize;
  return { gap, padding: gap, cellSize };
}

export function sizeToSpan(size: PanelWidgetSize | string): GridSpan {
  const normalized = normalizePanelWidgetSize(size);
  switch (normalized) {
    case '1x1': return { cols: 1, rows: 1 };
    case '2x2': return { cols: 2, rows: 2 };
    case '2x4': return { cols: 2, rows: 4 };
    case '4x1': return { cols: 4, rows: 1 };
    case '4x2': return { cols: 4, rows: 2 };
    case '4x4': return { cols: 4, rows: 4 };
    // Round is a 2x2 block; only its rendering is circular.
    case '2x2round': return { cols: 2, rows: 2 };
    default: return parseWidgetSizeSpan(normalized) ?? { cols: 4, rows: 4 };
  }
}

// Where a dragged widget drops: the top-left cell index rounded to the nearest
// cell and clamped so the rect stays inside the grid, so a multi-cell widget
// can start on any column or row.
export function snapDropCell(
  continuousCol: number,
  continuousRow: number,
  span: GridSpan,
  grid: { cols: number; rows: number },
): { col: number; row: number } {
  const maxCol = Math.max(0, grid.cols - span.cols);
  const maxRow = Math.max(0, grid.rows - span.rows);
  return {
    col: Math.min(Math.max(0, Math.round(continuousCol)), maxCol),
    row: Math.min(Math.max(0, Math.round(continuousRow)), maxRow),
  };
}

export function panelGridCapacityForCanvas(
  width: number,
  height: number,
  {
    surface = 'y70',
    dpi,
    sizing,
    shortSideSlots,
    exactGrid,
    columns,
    rows,
    gap = PANEL_GRID_GAP,
    padding = PANEL_GRID_PREVIEW_PADDING,
    paddingRatio,
    transposedTile = false,
  }: {
    surface?: PanelSurface;
    dpi?: number;
    sizing?: PanelGridSizing;
    // Overrides the density-derived short-axis slot count (portrait columns, landscape rows).
    shortSideSlots?: number;
    // Exact landscape (columns x rows) grid bypassing even-count rounding; portrait transposes it.
    exactGrid?: ExactGrid;
    columns?: number;
    rows?: number;
    gap?: number;
    padding?: number;
    // When set, gap/padding are solved via resolvePanelSpacing instead of
    // using the gap/padding arguments directly. Forced to 0 on a
    // single-widget surface (q60) regardless of the value passed in - any
    // inset there reads as a border around the one tile.
    paddingRatio?: number;
    // The single-widget tile has its axes swapped (a quarter-turn render).
    transposedTile?: boolean;
  } = {},
): PanelGridCapacity {
  // Y70 landscape transposes the portrait grid: the fixed long-axis cell
  // count becomes columns and the short-axis slot count becomes rows, so
  // cell geometry and capacity match portrait exactly. Explicit columns/rows
  // arguments own the geometry and bypass the transpose, mirroring
  // isPhoneLandscape below.
  const y70Landscape = surface === 'y70' && width > height
    && columns === undefined && rows === undefined;
  const shortAxisSlots = shortSideSlots ?? columnsForPhysicalSize(width, height, dpi, sizing);
  // A single-widget surface's grid IS its one tile: deriving it from the tile's
  // span makes the widget fill the glass on any such surface. This reproduces the
  // Q-series 2x4 exactly and gives the round Kraken glass its 2x2.
  const singleSpan = (() => {
    const size = singleWidgetSurfaceSize(surface, transposedTile);
    return size === undefined ? undefined : sizeToSpan(size);
  })();
  const defaultColumns = singleSpan
    ? singleSpan.cols
    : y70Landscape
      ? PANEL_Y70_LONG_AXIS_CELLS
      : shortAxisSlots;
  const defaultRows = singleSpan
    ? singleSpan.rows
    : y70Landscape
      ? shortAxisSlots
      : surface === 'y70' && height >= width
        // A forced column count (Widget size) keeps the cells square, so the rows follow from the height.
        ? (shortSideSlots === undefined ? PANEL_Y70_LONG_AXIS_CELLS : undefined)
        : undefined;
  const fixedRows = rows ?? defaultRows;
  const canvasW = Math.max(1, width);
  const canvasH = Math.max(1, height);
  const resolvedPaddingRatio = paddingRatio === undefined
    ? undefined
    : isSingleWidgetSurface(surface) ? 0 : paddingRatio;

  if (exactGrid && columns === undefined && rows === undefined && !isSingleWidgetSurface(surface)) {
    const landscape = canvasW >= canvasH;
    const exactCols = Math.max(1, Math.round(landscape ? exactGrid.columns : exactGrid.rows));
    const exactRows = Math.max(1, Math.round(landscape ? exactGrid.rows : exactGrid.columns));
    const shortExtent = Math.min(canvasW, canvasH);
    const shortCount = Math.min(exactCols, exactRows);
    const solveExactSpacing = (ratio: number): PanelSpacing => resolvePanelSpacing(shortExtent, shortCount, ratio);
    const exactSpacing: PanelInset = resolvedPaddingRatio === undefined
      ? { gap: Math.max(0, gap), padding: Math.max(0, padding) }
      : solveExactSpacing(resolvedPaddingRatio);
    const exactContentSpacing: PanelInset = resolvedPaddingRatio === undefined
      ? exactSpacing
      : solveExactSpacing(panelWidgetPaddingRatio(PANEL_WIDGET_PADDING_DEFAULT_PERCENT));
    const solveExact = (s: PanelInset): PanelGridGeometry => {
      const cellSize = Math.max(1, canvasW - s.padding * 2 - s.gap * (exactCols - 1)) / exactCols;
      const rowSize = Math.max(1, canvasH - s.padding * 2 - s.gap * (exactRows - 1)) / exactRows;
      return { columns: exactCols, rows: exactRows, cellSize, rowSize, gap: s.gap, padding: s.padding };
    };
    return withContentGeometry(solveExact(exactSpacing), solveExact(exactContentSpacing), true);
  }

  // Phone + promoted-monitor surfaces are fully responsive: in landscape the
  // short-axis capacity becomes rows and columns derive from the wider axis.
  const isPhoneLandscape = (surface === 'phone' || surface === 'monitor')
    && canvasW > canvasH && columns === undefined && fixedRows == null;

  // Landscape reflows solve spacing against the short (vertical) axis with
  // the short-axis slot count, so the gap matches the portrait solve of the
  // same physical panel and survives a rotation unchanged.
  const solveSpacing = (ratio: number): PanelSpacing => isPhoneLandscape
    ? resolvePanelSpacing(canvasH, toEvenRound(defaultColumns), ratio)
    : y70Landscape
      ? resolvePanelSpacing(canvasH, toEvenRound(shortAxisSlots), ratio)
      : resolvePanelSpacing(canvasW, toEvenRound(columns ?? defaultColumns), ratio);
  const spacing: PanelInset = resolvedPaddingRatio === undefined
    ? { gap: Math.max(0, gap), padding: Math.max(0, padding) }
    : solveSpacing(resolvedPaddingRatio);
  // The spacing the render scale is solved at: the stock slider value, so the
  // slider moves gaps while widget content keeps its size (the cells grow or
  // shrink around it). A single-widget surface has no slider and keeps its own.
  const contentSpacing: PanelInset = resolvedPaddingRatio === undefined || isSingleWidgetSurface(surface)
    ? spacing
    : solveSpacing(panelWidgetPaddingRatio(PANEL_WIDGET_PADDING_DEFAULT_PERCENT));

  if (isPhoneLandscape) {
    return phoneLandscapeGridCapacityForCanvas(canvasW, canvasH, defaultColumns, spacing, contentSpacing);
  }

  const safeColumns = toEvenRound(columns ?? defaultColumns);
  const solve = (s: PanelInset): PanelGridGeometry => {
    const cellSize = Math.max(1, canvasW - s.padding * 2 - s.gap * (safeColumns - 1)) / safeColumns;
    const contentH = Math.max(1, canvasH - s.padding * 2);
    const rows = fixedRows == null
      ? toEvenFloor((contentH + s.gap) / (cellSize + s.gap))
      : toEvenRound(fixedRows);
    const rowSize = fixedRows == null
      ? cellSize
      : Math.max(1, (contentH - s.gap * (rows - 1)) / rows);
    return { columns: safeColumns, rows, cellSize, rowSize, gap: s.gap, padding: s.padding };
  };
  return withContentGeometry(solve(spacing), solve(contentSpacing), surfaceScalesContentToShortSide(surface));
}

function phoneLandscapeGridCapacityForCanvas(
  canvasW: number,
  canvasH: number,
  shortAxisSlots: number,
  spacing: PanelInset,
  contentSpacing: PanelInset,
): PanelGridCapacity {
  const safeRows = toEvenRound(shortAxisSlots);
  const solve = (s: PanelInset): PanelGridGeometry => {
    const rowSize = Math.max(1, (Math.max(1, canvasH - s.padding * 2) - s.gap * (safeRows - 1)) / safeRows);
    const columns = toEvenFloor((Math.max(1, canvasW - s.padding * 2) + s.gap) / (rowSize + s.gap));
    return { columns, rows: safeRows, cellSize: rowSize, rowSize, gap: s.gap, padding: s.padding };
  };
  return withContentGeometry(solve(spacing), solve(contentSpacing));
}

// The live solve renders the grid; the stock solve sizes widget content and the immersive overlay.
function withContentGeometry(live: PanelGridGeometry, stock: PanelGridGeometry, shortSide = false): PanelGridCapacity {
  return {
    ...live,
    // contentScale drives --panel-scale (the widget render scale ratio). Use
    // the cell width rather than min(cell, row) so fixed-row surfaces (y70,
    // q60) with short rows don't shrink widget content; the cellScaler CSS
    // override handles the non-square card height per-surface. A short-side
    // surface takes min(cell, row) so its one tile keeps its design height.
    contentScale: shortSide ? Math.min(stock.cellSize, stock.rowSize) : stock.cellSize,
    contentGap: stock.gap,
    contentColumns: stock.columns,
    contentRows: stock.rows,
  };
}

export function panelPhysicalSize(width: number, height: number, dpi: number): {
  widthInches: number;
  heightInches: number;
  shortSideInches: number;
  diagonalInches: number;
} {
  const safeDpi = Number.isFinite(dpi) && dpi > 0 ? dpi : 1;
  const widthInches = Math.max(0, width) / safeDpi;
  const heightInches = Math.max(0, height) / safeDpi;
  return {
    widthInches,
    heightInches,
    shortSideInches: Math.min(widthInches, heightInches),
    diagonalInches: Math.hypot(widthInches, heightInches),
  };
}

export function columnsForPhysicalSize(
  width: number,
  height: number,
  dpi: number | undefined,
  sizing: PanelGridSizing | undefined,
): number {
  if (!Number.isFinite(dpi) || !dpi || dpi <= 0) return toEvenRound(PANEL_GRID_COLS);
  const configuredJumpAtInches = sizing?.shortSideJumpAtInches;
  const jumpAtInches = configuredJumpAtInches !== undefined && Number.isFinite(configuredJumpAtInches)
    ? Math.max(1, configuredJumpAtInches)
    : DEFAULT_PANEL_GRID_SHORT_SIDE_JUMP_INCHES;
  const physical = panelPhysicalSize(width, height, dpi);
  if (physical.shortSideInches < jumpAtInches) return toEvenRound(PANEL_GRID_COLS);
  // Steps of four keep a Widget size half of the count even.
  const step = PANEL_GRID_COLS * PANEL_GRID_CELL_INCHES;
  // Never odd, so a 2x2 tile always fits.
  return toEvenRound(Math.max(PANEL_LARGE_GRID_COLS, PANEL_GRID_COLS * Math.round(physical.shortSideInches / step)));
}

function toEvenRound(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

function toEvenFloor(value: number): number {
  const floored = Math.max(2, Math.floor(value));
  return floored % 2 === 0 ? floored : Math.max(2, floored - 1);
}
