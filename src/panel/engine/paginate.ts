import type { PanelLayout, PanelPage, PanelWidget } from '../types';
import { sizeToSpan } from './grid';
import { createUuid } from '../../lib/uuid';

export interface PaginateCapacity {
  gridCols: number;
  pageRows: number;
}

/** True if rects `a` and `b` intersect. */
export function rectsOverlap(
  a: { col: number; row: number; colSpan: number; rowSpan: number },
  b: { col: number; row: number; colSpan: number; rowSpan: number },
): boolean {
  return a.col < b.col + b.colSpan
    && b.col < a.col + a.colSpan
    && a.row < b.row + b.rowSpan
    && b.row < a.row + a.rowSpan;
}

export interface WidgetRect { col: number; row: number; colSpan: number; rowSpan: number; }

export function widgetRect(w: PanelWidget, cols: number): WidgetRect {
  const span = sizeToSpan(w.size);
  const colSpan = Math.max(1, Math.min(span.cols, cols));
  const rowSpan = Math.max(1, span.rows);
  return { col: w.col, row: w.row, colSpan, rowSpan };
}

/** Rows the dock must leave free: every page widget but the 4x1 Deck strip is at least this tall. */
const MIN_PAGE_ROWS = 2;

export type DockEdge = 'top' | 'bottom';

/** The docked widget's edge, read from its row so it holds on a grid of any height. */
export function dockEdge(docked: PanelWidget): DockEdge {
  return docked.row <= 0 ? 'top' : 'bottom';
}

/** The full-width rows the docked widget reserves on every page. */
export function dockBand(docked: PanelWidget | undefined, cols: number, rows: number): WidgetRect | undefined {
  if (!docked) return undefined;
  const { rowSpan } = widgetRect(docked, cols);
  return { col: 0, row: dockEdge(docked) === 'top' ? 0 : Math.max(0, rows - rowSpan), colSpan: cols, rowSpan };
}

/** The docked widget flush against its edge and inside the columns; null when it leaves no room for page widgets. */
export function snapDock(docked: PanelWidget, cols: number, rows: number): PanelWidget | null {
  const rect = widgetRect(docked, cols);
  if (rows - rect.rowSpan < MIN_PAGE_ROWS) return null;
  const col = Math.max(0, Math.min(docked.col, cols - rect.colSpan));
  const row = dockEdge(docked) === 'top' ? 0 : rows - rect.rowSpan;
  return col === docked.col && row === docked.row ? docked : { ...docked, col, row };
}

/** Fits the dock to this grid: kept on its edge, or moved onto the first page when a page widget would not fit beside it. */
function settleDock(layout: PanelLayout, cols: number, rows: number): PanelLayout {
  const { docked, ...rest } = layout;
  if (!docked) return layout;
  const snapped = snapDock(docked, cols, rows);
  const pageRows = rows - widgetRect(docked, cols).rowSpan;
  const fits = snapped && layout.pages.every(p => p.widgets.every(w => {
    const { rowSpan } = widgetRect(w, cols);
    return rowSpan <= pageRows || rowSpan > rows;
  }));
  if (fits) return snapped === docked ? layout : { ...layout, docked: snapped };
  const [first, ...others] = layout.pages;
  return { ...rest, pages: [{ ...first, id: first?.id ?? createUuid(), widgets: [...(first?.widgets ?? []), docked] }, ...others] };
}

/**
 * Returns the first row-major (col, row) where a widget of the given
 * span fits without overlapping any of `existing`. Returns null if no
 * fit is found within (cols, rows).
 */
export function firstFreeRect(
  existing: readonly PanelWidget[],
  cols: number,
  rows: number,
  colSpan: number,
  rowSpan: number,
  reserved?: WidgetRect,
): { col: number; row: number } | null {
  const cs = Math.max(1, Math.min(colSpan, cols));
  const rs = Math.max(1, rowSpan);
  const rects = existing.map(w => widgetRect(w, cols));
  if (reserved) rects.push(reserved);
  for (let r = 0; r + rs <= rows; r++) {
    for (let c = 0; c + cs <= cols; c++) {
      const candidate = { col: c, row: r, colSpan: cs, rowSpan: rs };
      if (!rects.some(rect => rectsOverlap(rect, candidate))) {
        return { col: c, row: r };
      }
    }
  }
  return null;
}

/** True if any two widgets on the page overlap, or any widget overlaps the rows reserved by the dock. */
export function pageHasOverlap(
  widgets: readonly PanelWidget[],
  cols: number,
  reserved?: WidgetRect,
): boolean {
  const rects = widgets.map(w => widgetRect(w, cols));
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (rectsOverlap(rects[i], rects[j])) return true;
    }
  }
  return reserved !== undefined && rects.some(r => rectsOverlap(r, reserved));
}

/** True if every widget sits inside the grid and none overlap each other or the rows reserved by the dock. */
export function pageFitsGrid(
  widgets: readonly PanelWidget[],
  cols: number,
  rows: number,
  reserved?: WidgetRect,
): boolean {
  for (const w of widgets) {
    const rect = widgetRect(w, cols);
    if (rect.col < 0 || rect.row < 0) return false;
    if (rect.col + rect.colSpan > cols || rect.row + rect.rowSpan > rows) return false;
  }
  return !pageHasOverlap(widgets, cols, reserved);
}

/**
 * First free rect for a span, scanned in the grid's long-axis order.
 * `columnMajor` walks top-to-bottom within a column before moving right
 * (landscape flow); otherwise left-to-right within a row before moving
 * down (portrait flow). Scans every cell for the tightest fit. Null if
 * nothing fits inside (cols, rows).
 */
function firstFitCell(
  occupied: WidgetRect[],
  cols: number,
  rows: number,
  colSpan: number,
  rowSpan: number,
  columnMajor: boolean,
): { col: number; row: number } | null {
  const fits = (col: number, row: number) =>
    !occupied.some(o => rectsOverlap(o, { col, row, colSpan, rowSpan }));
  if (columnMajor) {
    for (let c = 0; c + colSpan <= cols; c++) {
      for (let r = 0; r + rowSpan <= rows; r++) {
        if (fits(c, r)) return { col: c, row: r };
      }
    }
  } else {
    for (let r = 0; r + rowSpan <= rows; r++) {
      for (let c = 0; c + colSpan <= cols; c++) {
        if (fits(c, r)) return { col: c, row: r };
      }
    }
  }
  return null;
}

/**
 * Repacks a page so every widget fits the (cols, rows) grid without
 * overlapping. Flow follows the grid's long axis: landscape (wider than
 * tall) fills top-to-bottom then rightward; portrait fills left-to-right
 * then downward. Widgets are sequenced by their pre-repack position in
 * that same order so the visual reading order survives a rotation, and
 * placed first-fit (so a big tile claims its block before small ones
 * fragment the grid). Output keeps the input array order so callers can
 * diff positions by index. Over-capacity pages (more widget area than
 * the grid holds) push the leftover past the flow edge without
 * overlapping - that clip is pagination's problem, not packing's.
 */
export function repackToFit(
  widgets: readonly PanelWidget[],
  cols: number,
  rows: number,
  columnMajor = cols > rows,
  reserved?: WidgetRect,
): PanelWidget[] {
  const ordered = widgets
    .map((w, i) => ({ w, i }))
    .sort((a, b) => {
      const primaryA = columnMajor ? a.w.col : a.w.row;
      const primaryB = columnMajor ? b.w.col : b.w.row;
      if (primaryA !== primaryB) return primaryA - primaryB;
      const secondaryA = columnMajor ? a.w.row : a.w.col;
      const secondaryB = columnMajor ? b.w.row : b.w.col;
      if (secondaryA !== secondaryB) return secondaryA - secondaryB;
      return a.i - b.i;
    });
  const occupied: WidgetRect[] = reserved ? [reserved] : [];
  const out = new Array<PanelWidget>(widgets.length);
  for (const { w, i } of ordered) {
    const span = sizeToSpan(w.size);
    const colSpan = Math.max(1, Math.min(span.cols, cols));
    const rowSpan = Math.max(1, span.rows);
    let slot = firstFitCell(occupied, cols, rows, colSpan, rowSpan, columnMajor);
    if (!slot) {
      slot = columnMajor
        ? { col: occupied.reduce((m, o) => Math.max(m, o.col + o.colSpan), 0), row: 0 }
        : { col: 0, row: occupied.reduce((m, o) => Math.max(m, o.row + o.rowSpan), 0) };
    }
    occupied.push({ col: slot.col, row: slot.row, colSpan, rowSpan });
    out[i] = { ...w, col: slot.col, row: slot.row };
  }
  return out;
}

const fitsColumns = (w: PanelWidget, cols: number) => w.col + sizeToSpan(w.size).cols <= cols;

/**
 * Render-only: widgets past the right edge of `cols` show below the rest, from
 * the left, in reading order. One keeps its cell in `previous` while that cell
 * is free, so a drop beside it does not push it further down.
 */
export function overflowLayout(layout: PanelLayout, cols: number, previous?: PanelLayout | null): PanelLayout {
  const before = new Map(previous?.pages.flatMap(p => p.widgets.map(w => [w.id, w] as const)));
  let changed = false;
  const pages = layout.pages.map(page => {
    if (page.widgets.every(w => fitsColumns(w, cols))) return page;
    changed = true;
    const occupied = page.widgets.filter(w => fitsColumns(w, cols)).map(w => widgetRect(w, cols));
    const top = occupied.reduce((m, o) => Math.max(m, o.row + o.rowSpan), 0);
    const spilled = page.widgets
      .filter(w => !fitsColumns(w, cols))
      .sort((a, b) => a.row - b.row || a.col - b.col);
    const shown = new Map<string, { col: number; row: number }>();
    const place = (w: PanelWidget, slot: { col: number; row: number }) => {
      occupied.push({ ...widgetRect(w, cols), ...slot });
      shown.set(w.id, slot);
    };
    for (const w of spilled) {
      const was = before.get(w.id);
      if (!was) continue;
      const rect = { ...widgetRect(w, cols), col: was.col, row: was.row };
      if (rect.col + rect.colSpan <= cols && !occupied.some(o => rectsOverlap(o, rect))) place(w, was);
    }
    // Blocks the rows above so first-fit starts at the bottom left.
    occupied.push({ col: 0, row: 0, colSpan: cols, rowSpan: top });
    // Stacking every spilled widget below everything is always a fit.
    const rows = spilled.reduce(
      (sum, w) => sum + widgetRect(w, cols).rowSpan,
      occupied.reduce((m, o) => Math.max(m, o.row + o.rowSpan), 0),
    );
    for (const w of spilled) {
      if (shown.has(w.id)) continue;
      const rect = widgetRect(w, cols);
      place(w, firstFitCell(occupied, cols, rows, rect.colSpan, rect.rowSpan, false)!);
    }
    return { ...page, widgets: page.widgets.map(w => {
      const slot = shown.get(w.id);
      return slot ? { ...w, col: slot.col, row: slot.row } : w;
    }) };
  });
  return changed ? { ...layout, pages } : layout;
}

/**
 * Maps a write made against `shown` (overflowLayout of `stored`) back for
 * storage: a moved-down widget the write left untouched keeps its stored cell
 * unless the write filled it.
 */
export function restoreOverflowPositions(next: PanelLayout, stored: PanelLayout, shown: PanelLayout): PanelLayout {
  const byId = (layout: PanelLayout) => new Map(layout.pages.flatMap(p => p.widgets.map(w => [w.id, w] as const)));
  const storedById = byId(stored);
  const shownById = byId(shown);
  const pages = next.pages.map(page => {
    const restore = new Map<string, PanelWidget>();
    for (const w of page.widgets) {
      const was = shownById.get(w.id);
      const home = storedById.get(w.id);
      if (!was || !home) continue;
      const displaced = was.col !== home.col || was.row !== home.row;
      const untouched = w.col === was.col && w.row === was.row && w.size === home.size;
      if (displaced && untouched) restore.set(w.id, home);
    }
    if (restore.size === 0) return page;
    const rect = (w: PanelWidget) => widgetRect(restore.get(w.id) ?? w, Number.POSITIVE_INFINITY);
    // A blocked widget stays where it was shown, which can block another.
    let blocked = true;
    while (blocked) {
      blocked = false;
      for (const id of [...restore.keys()]) {
        const home = rect(restore.get(id)!);
        if (page.widgets.some(o => o.id !== id && rectsOverlap(home, rect(o)))) {
          restore.delete(id);
          blocked = true;
        }
      }
    }
    return { ...page, widgets: page.widgets.map(w => {
      const home = restore.get(w.id);
      return home ? { ...w, col: home.col, row: home.row } : w;
    }) };
  });
  return { ...next, pages };
}

/** Rows down to the bottom edge of the lowest widget on any page or dock. */
export function layoutRowExtent(layout: PanelLayout): number {
  let bottom = 0;
  for (const page of layout.pages) {
    for (const w of page.widgets) bottom = Math.max(bottom, w.row + Math.max(1, sizeToSpan(w.size).rows));
  }
  if (layout.docked) bottom = Math.max(bottom, layout.docked.row + Math.max(1, sizeToSpan(layout.docked.size).rows));
  return bottom;
}

/**
 * Re-fits every widget to the given capacity. Each (col, row) is first
 * clamped so its rect stays in bounds; clamping toward the same edge can
 * collapse a stack onto one cell (portrait to landscape shrinks the row
 * axis, so widgets pinned past the new last row land on top of each
 * other). When a page still overlaps after clamping, it is repacked to
 * fit the current grid (`repackToFit`, long-axis flow) so nothing
 * overlaps or clips; a page that clamps cleanly keeps its positions and
 * any intentional gaps. A page holding more widget area than the grid
 * (a scale-up, a layout saved for a bigger grid) spills what does not fit
 * onto following pages (`reflowPage`), so no page ever draws an overlap.
 * Returns the same layout reference when nothing changes so consumers can
 * `===`-check (PanelDevicePage's conform effect would otherwise setLayout
 * every render).
 */
export function repaginatePanelLayout(layout: PanelLayout, capacity: PaginateCapacity): PanelLayout {
  const cols = Math.max(1, Math.floor(capacity.gridCols));
  const rows = Math.max(1, Math.floor(capacity.pageRows));
  const settled = settleDock(layout, cols, rows);
  const reserved = dockBand(settled.docked, cols, rows);
  let changed = settled !== layout;

  const takenIds = new Set(settled.pages.map(p => p.id));
  const pages: PanelPage[] = settled.pages.flatMap(page => {
    const clamped = page.widgets.map(w => {
      const span = sizeToSpan(w.size);
      const colSpan = Math.max(1, Math.min(span.cols, cols));
      const rowSpan = Math.max(1, span.rows);
      const col = Math.max(0, Math.min(w.col, cols - colSpan));
      const row = Math.max(0, Math.min(w.row, Math.max(0, rows - rowSpan)));
      return { ...w, col, row };
    });
    // Repack from the original (pre-clamp) positions to keep reading order,
    // but only adopt it if it actually fits.
    let widgets = clamped;
    if (pageHasOverlap(clamped, cols, reserved)) {
      const repacked = repackToFit(page.widgets, cols, rows, cols > rows, reserved);
      if (pageFitsGrid(repacked, cols, rows, reserved)) widgets = repacked;
    }
    // A lone widget has nothing to overlap, and repackToFit above already moved it off the dock's rows.
    if (widgets.length > 1 && !pageFitsGrid(widgets, cols, rows, reserved)) {
      changed = true;
      return reflowPage(page, cols, rows, overflowPageIds(page.id, takenIds), undefined, reserved);
    }
    const pageChanged = widgets.some((w, i) =>
      w.col !== page.widgets[i].col || w.row !== page.widgets[i].row);
    if (!pageChanged) return [page];
    changed = true;
    return [{ ...page, widgets }];
  });
  return changed ? { ...settled, pages } : layout;
}

/**
 * Lays one page out on the grid with nothing overlapping, in reading order:
 * each widget takes the first free rect of the current page, and one that does
 * not fit opens a page right after it, never going back to fill an earlier
 * page, so the order survives. `idFor(n)` names the nth added page. A widget
 * taller than the whole grid gets a page to itself, clamped to its corner, so
 * a re-run finds a lone widget and changes nothing. `first` is placed ahead of
 * the rest.
 */
function reflowPage(
  page: PanelPage,
  cols: number,
  rows: number,
  idFor: (n: number) => string,
  first?: string,
  reserved?: WidgetRect,
): PanelPage[] {
  const out: PanelPage[] = [];
  let current: PanelWidget[] = [];
  const close = () => {
    out.push({ ...page, id: out.length === 0 ? page.id : idFor(out.length), widgets: current });
    current = [];
  };
  const ordered = flattenPages([page]);
  const lead = ordered.filter(w => w.id === first);
  for (const w of [...lead, ...ordered.filter(o => o.id !== first)]) {
    const rect = widgetRect(w, cols);
    if (rect.rowSpan > rows) {
      if (current.length > 0) close();
      current.push({ ...w, col: 0, row: 0 });
      close();
      continue;
    }
    let slot = firstFreeRect(current, cols, rows, rect.colSpan, rect.rowSpan, reserved);
    if (!slot && current.length > 0) {
      close();
      slot = firstFreeRect(current, cols, rows, rect.colSpan, rect.rowSpan, reserved);
    }
    current.push({ ...w, col: slot?.col ?? 0, row: slot?.row ?? 0 });
  }
  if (current.length > 0 || out.length === 0) close();
  return out;
}

// Names spill pages after their source page, skipping any id the layout already holds.
function overflowPageIds(pageId: string, taken: Set<string>) {
  return (n: number) => {
    let id = `${pageId}-overflow-${n}`;
    for (let k = n; taken.has(id); k++) id = `${pageId}-overflow-${k + 1}`;
    taken.add(id);
    return id;
  };
}

/**
 * Reflows every page that does not fit the grid (a Widget scale change): its
 * widgets keep their reading order and sizes, what does not fit opens a page
 * right after it, and past maxPages is dropped. Pages that already fit keep
 * their cells. Returns the input when every page already fits.
 */
export function reflowLayoutToPages(
  source: PanelLayout,
  capacity: PaginateCapacity,
  maxPages: number,
): { layout: PanelLayout; dropped: PanelWidget[] } {
  const cols = Math.max(1, Math.floor(capacity.gridCols));
  const rows = Math.max(1, Math.floor(capacity.pageRows));
  const layout = settleDock(source, cols, rows);
  const reserved = dockBand(layout.docked, cols, rows);
  if (layout.pages.every(p => pageFitsGrid(p.widgets, cols, rows, reserved))) return { layout, dropped: [] };
  const dropped: PanelWidget[] = [];
  const pages: PanelPage[] = [];
  layout.pages.forEach((page, index) => {
    const reflowed = pageFitsGrid(page.widgets, cols, rows, reserved)
      ? [page]
      : reflowPage(page, cols, rows, () => createUuid(), index === 0 ? layout.immersiveOnLoadWidgetId : undefined, reserved);
    for (const [n, out] of reflowed.entries()) {
      // A stored page stays even when emptied: activePageId may name it.
      if (n === 0 || pages.length + (layout.pages.length - index - 1) < maxPages) pages.push(out);
      else dropped.push(...out.widgets);
    }
  });
  return { layout: { ...layout, pages }, dropped };
}

/**
 * Walks every page's widgets in canonical (col, row) row-major order.
 * (col, row) is canonical; storage order is not.
 */
export function flattenPages(pages: PanelPage[]): PanelWidget[] {
  return pages.flatMap(page =>
    page.widgets.slice().sort((a, b) => {
      if (a.row !== b.row) return a.row - b.row;
      return a.col - b.col;
    }),
  );
}

function insideGrid(rect: WidgetRect, cols: number, rows: number): boolean {
  return rect.col >= 0 && rect.row >= 0 && rect.col + rect.colSpan <= cols && rect.row + rect.rowSpan <= rows;
}

// Places each widget on one page in order: it keeps its cell when that sits inside
// the grid clear of those already placed, else takes the first free rect.
function fillPage(
  widgets: readonly PanelWidget[],
  cols: number,
  rows: number,
  reserved?: WidgetRect,
): { placed: PanelWidget[]; overflow: PanelWidget[] } {
  const placed: PanelWidget[] = [];
  const overflow: PanelWidget[] = [];
  for (const w of widgets) {
    const rect = widgetRect(w, cols);
    if (
      insideGrid(rect, cols, rows)
      && !placed.some(o => rectsOverlap(widgetRect(o, cols), rect))
      && !(reserved && rectsOverlap(reserved, rect))
    ) {
      placed.push(w);
      continue;
    }
    const slot = firstFreeRect(placed, cols, rows, rect.colSpan, rect.rowSpan, reserved);
    if (slot) placed.push({ ...w, col: slot.col, row: slot.row });
    else overflow.push(w);
  }
  return { placed, overflow };
}

/**
 * Fits every widget onto one page of the given grid (fillPage); what does not
 * fit is dropped. Returns the input when it already fits one page.
 */
export function fitLayoutToSinglePage(
  source: PanelLayout,
  capacity: PaginateCapacity,
): { layout: PanelLayout; dropped: PanelWidget[] } {
  if (source.pages.length === 0) return { layout: source, dropped: [] };
  const cols = Math.max(1, Math.floor(capacity.gridCols));
  const rows = Math.max(1, Math.floor(capacity.pageRows));
  const layout = settleDock(source, cols, rows);
  const reserved = dockBand(layout.docked, cols, rows);
  const all = layout.pages.flatMap(p => p.widgets);
  if (layout.pages.length === 1 && pageFitsGrid(all, cols, rows, reserved)) return { layout, dropped: [] };
  const { placed, overflow } = fillPage(flattenPages(layout.pages), cols, rows, reserved);
  const first = layout.pages[0];
  return {
    layout: { ...layout, activePageId: first?.id, pages: [{ ...first, id: first?.id ?? '', widgets: placed }] },
    dropped: overflow,
  };
}

/** Moves every widget onto the first page at the nearest free cells; one with no free cell stays held on its page. */
export function foldIntoFirstPage(layout: PanelLayout, capacity: PaginateCapacity): { layout: PanelLayout; changed: boolean } {
  if (layout.pages.length <= 1) return { layout, changed: false };
  const cols = Math.max(1, Math.floor(capacity.gridCols));
  const rows = Math.max(1, Math.floor(capacity.pageRows));
  const reserved = dockBand(layout.docked, cols, rows);
  const first = layout.pages[0];
  const origin = new Map<string, string>();
  for (const page of layout.pages) for (const w of page.widgets) origin.set(w.id, page.id);
  const { placed, overflow } = fillPage(flattenPages(layout.pages), cols, rows, reserved);
  const heldIds = new Set(layout.pages.slice(1).flatMap(p => p.widgets.map(w => w.id)));
  const sameFirst = placed.length === first.widgets.length
    && placed.every(p => first.widgets.some(w => w.id === p.id && w.col === p.col && w.row === p.row));
  if (sameFirst && overflow.length === heldIds.size && overflow.every(w => heldIds.has(w.id)) && layout.pages.every(p => p.widgets.length > 0 || p === first)) {
    return { layout, changed: false };
  }
  const held = layout.pages.slice(1)
    .map(page => ({ ...page, widgets: overflow.filter(w => origin.get(w.id) === page.id) }))
    .filter(page => page.widgets.length > 0);
  const stranded = overflow.filter(w => origin.get(w.id) === first.id);
  const kept: PanelPage[] = [{ ...first, widgets: placed }, ...held];
  if (stranded.length > 0) kept.push({ id: createUuid(), widgets: stranded });
  return { layout: { ...layout, activePageId: first.id, pages: kept }, changed: true };
}

/** The pages a single-page panel does not render, to be written back unchanged with every edit. */
export function heldPages(layout: PanelLayout): PanelPage[] {
  return layout.pages.slice(1);
}

/** The layout a single-page panel renders: its first page only. */
export function firstPageView(layout: PanelLayout): PanelLayout {
  if (layout.pages.length <= 1) return layout;
  return { ...layout, activePageId: layout.pages[0].id, pages: layout.pages.slice(0, 1) };
}

/** Re-attaches held pages to an edited single-page layout so no stored widget is lost. */
export function withHeldPages(next: PanelLayout, held: PanelPage[]): PanelLayout {
  if (held.length === 0) return next;
  const have = new Set(next.pages.map(p => p.id));
  return { ...next, pages: [...next.pages, ...held.filter(p => !have.has(p.id))] };
}

/**
 * Fits each page to the given grid (fillPage); what a page cannot hold opens a
 * new page right after it, and past maxPages is dropped. Returns the input when
 * every page already fits.
 */
export function fitLayoutToPages(
  source: PanelLayout,
  capacity: PaginateCapacity,
  maxPages: number,
): { layout: PanelLayout; dropped: PanelWidget[] } {
  const cols = Math.max(1, Math.floor(capacity.gridCols));
  const rows = Math.max(1, Math.floor(capacity.pageRows));
  const layout = settleDock(source, cols, rows);
  const reserved = dockBand(layout.docked, cols, rows);
  if (layout.pages.every(p => pageFitsGrid(p.widgets, cols, rows, reserved))) return { layout, dropped: [] };
  const pages: PanelPage[] = [];
  const dropped: PanelWidget[] = [];
  layout.pages.forEach((page, index) => {
    let id = page.id;
    // Immersive-on-load is honoured on the first page only, so its widget places first
    // there; widgets already inside the grid then keep their cells before the rest move.
    const mark = index === 0 ? layout.immersiveOnLoadWidgetId : undefined;
    const rank = (w: PanelWidget) => (w.id === mark ? 0 : insideGrid(widgetRect(w, cols), cols, rows) ? 1 : 2);
    let pending: readonly PanelWidget[] = flattenPages([page]).sort((a, b) => rank(a) - rank(b));
    for (;;) {
      const { placed, overflow } = fillPage(pending, cols, rows, reserved);
      // A stored page stays even when emptied: activePageId may name it.
      if (id === page.id) pages.push({ ...page, widgets: placed });
      else if (placed.length > 0) pages.push({ id, widgets: placed });
      if (overflow.length === 0) return;
      // Nothing placed means no empty page holds them; later stored pages keep their room.
      if (placed.length === 0 || pages.length + (layout.pages.length - index - 1) >= maxPages) {
        dropped.push(...overflow);
        return;
      }
      id = createUuid();
      pending = overflow;
    }
  });
  return { layout: { ...layout, pages }, dropped };
}
