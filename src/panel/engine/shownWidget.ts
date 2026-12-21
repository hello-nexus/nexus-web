import { isFreeformWidgetSize, type PanelWidget } from '../types';
import { keepsFreeformSpan, lookupApp } from '../widgets/registry';
import { clampFreeformSize, spanToSize } from './freeformResize';
import { sizeToSpan } from './grid';
import { dockEdge } from './paginate';

/** The page widget as this grid draws it: a kept span the grid cannot hold shrinks, clear of the dock when it is too tall (it then has the page to itself). The stored size is untouched. */
export function shownWidget(widget: PanelWidget, docked: PanelWidget | undefined, bounds: { cols: number; rows: number }): PanelWidget {
  const meta = lookupApp(widget.type)?.meta;
  if (!isFreeformWidgetSize(widget.size) && !(meta && keepsFreeformSpan(meta, widget.size))) return widget;
  const span = sizeToSpan(widget.size);
  if (span.rows > bounds.rows) {
    const dockRows = docked ? sizeToSpan(docked.size).rows : 0;
    const size = spanToSize({ cols: Math.min(span.cols, bounds.cols), rows: Math.max(1, bounds.rows - dockRows) });
    return { ...widget, size, row: docked && dockEdge(docked) === 'top' ? dockRows : 0 };
  }
  const size = clampFreeformSize(widget.size, bounds);
  return size === widget.size ? widget : { ...widget, size };
}
