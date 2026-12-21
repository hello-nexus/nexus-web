import { isFreeformWidgetSize, type PanelLayout, type PanelWidget } from '../types';
import { keepsFreeformSpan, lookupApp } from '../widgets/registry';
import { clampFreeformSize, spanToSize } from './freeformResize';
import { sizeToSpan } from './grid';
import { repaginatePanelLayout, snapDock, type PaginateCapacity } from './paginate';

const keepsSpan = (widget: PanelWidget): boolean => {
  if (isFreeformWidgetSize(widget.size)) return true;
  const meta = lookupApp(widget.type)?.meta;
  return meta !== undefined && keepsFreeformSpan(meta, widget.size);
};

/** The page widget as this grid draws it: a kept span the grid cannot hold shrinks. The stored size is untouched. */
export function shownWidget(widget: PanelWidget, bounds: { cols: number; rows: number }): PanelWidget {
  if (!keepsSpan(widget)) return widget;
  const span = sizeToSpan(widget.size);
  if (span.cols <= bounds.cols && span.rows <= bounds.rows) return widget;
  const size = isFreeformWidgetSize(widget.size)
    ? clampFreeformSize(widget.size, bounds)
    : spanToSize({ cols: Math.min(span.cols, bounds.cols), rows: Math.min(span.rows, bounds.rows) });
  return size === widget.size ? widget : { ...widget, size };
}

/** Gives a kept span taller than the grid the rows the dock leaves free, so layout operations see the tile that is drawn. Write back through `keepStoredSizes`. */
export function shrinkToGrid(layout: PanelLayout, capacity: PaginateCapacity): PanelLayout {
  const cols = Math.max(1, Math.floor(capacity.gridCols));
  const rows = Math.max(1, Math.floor(capacity.pageRows));
  const docked = layout.docked && snapDock(layout.docked, cols, rows);
  const dockRows = docked ? sizeToSpan(docked.size).rows : 0;
  // Same test as the pager's settleDock: a widget that is not shrunk and does not fit beside the dock undocks it.
  const undocks = layout.pages.some(p => p.widgets.some(w => {
    const span = sizeToSpan(w.size).rows;
    return span <= rows && span > rows - dockRows;
  }));
  const free = { cols, rows: undocks ? rows : rows - dockRows };
  let changed = false;
  const pages = layout.pages.map(page => {
    const widgets = page.widgets.map(w => (sizeToSpan(w.size).rows > rows ? shownWidget(w, free) : w));
    if (widgets.every((w, i) => w === page.widgets[i])) return page;
    changed = true;
    return { ...page, widgets };
  });
  return changed ? { ...layout, pages } : layout;
}

/** Undoes `shrinkToGrid` on an edited layout: a widget still at its shrunk size gets back the size it has in `stored`. */
export function keepStoredSizes(next: PanelLayout, stored: PanelLayout, capacity: PaginateCapacity): PanelLayout {
  const shrunk = shrinkToGrid(stored, capacity);
  if (shrunk === stored) return next;
  const homes = new Map(stored.pages.flatMap((page, p) => page.widgets.flatMap((home, i) => {
    const { size } = shrunk.pages[p].widgets[i];
    return size === home.size ? [] : [[home.id, { shown: size, stored: home.size }] as const];
  })));
  return { ...next, pages: next.pages.map(page => ({ ...page, widgets: page.widgets.map(w => {
    const home = homes.get(w.id);
    return home?.shown === w.size ? { ...w, size: home.stored } : w;
  }) })) };
}

/** `repaginatePanelLayout` around the tiles as drawn, with stored sizes kept; the same reference when nothing moves. */
export function repaginateKeepingSizes(layout: PanelLayout, capacity: PaginateCapacity): PanelLayout {
  const shrunk = shrinkToGrid(layout, capacity);
  const placed = repaginatePanelLayout(shrunk, capacity);
  return placed === shrunk ? layout : keepStoredSizes(placed, layout, capacity);
}
