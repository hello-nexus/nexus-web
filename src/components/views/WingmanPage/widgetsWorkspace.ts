import type { WingmanWidget } from '../../../api/wingmanWidgets';
import { typeForMarketplace } from '../../../widgets/marketplaceRegistry';
import { wingmanWidgetSizes } from '../../../widgets/wingmanSizes';
import type { PanelLayout } from '../../../panel/types';
import { MAX_ASK_CHARS } from './wingmanUtils';
import { sizeToSpan } from '../../../panel/engine/grid';
import { previewFit } from '../../../panel/widgets/common/widgetPreviewFit';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Widgets touched during this visit first, newest touch first; the rest follow in service order. */
export function orderWidgets(widgets: readonly WingmanWidget[], touched: readonly string[]): WingmanWidget[] {
  const rank = (w: WingmanWidget) => touched.indexOf(w.id);
  return widgets.map((w, i) => ({ w, i })).sort((a, b) => {
    const ra = rank(a.w);
    const rb = rank(b.w);
    if (ra !== rb) return ra < 0 ? 1 : rb < 0 ? -1 : ra - rb;
    return a.i - b.i;
  }).map(x => x.w);
}

/** The ask text for a widget request; a target widget turns it into a change. */
export function widgetAskPrompt(t: T, request: string, target: WingmanWidget | null): string {
  return target
    ? t('wingman.widgets.askUpdate', { name: target.name, id: target.id, request })
    : t('wingman.widgets.askCreate', { request });
}

/** The fixed wording around the request is not the user's text, so it does not count against the ask limit. */
export function widgetTextLimit(t: T, target: WingmanWidget | null): number {
  return Math.max(1, MAX_ASK_CHARS - widgetAskPrompt(t, '', target).length);
}

/** The size the widget is placed at on the dashboard, or null when it is not placed there. */
export function placedSizeOf(layout: PanelLayout | null, widgetId: string): string | null {
  const type = typeForMarketplace(widgetId);
  const placed = layout?.pages.flatMap(page => page.widgets).find(w => w.type === type);
  return placed?.size ?? null;
}

/** The sizes the preview switches between: the widget's declared sizes that Wingman widgets may use. */
export function previewSizes(widget: Pick<WingmanWidget, 'sizes'>): string[] {
  return wingmanWidgetSizes(widget.sizes);
}

/**
 * The size the preview shows: the one the owner picked, else the size the widget is placed at, else its default.
 * A pick or placement the widget does not offer is ignored.
 */
export function previewSize(widget: Pick<WingmanWidget, 'sizes' | 'defaultSize'>, placed: string | null, picked: string | null): string {
  const offered = previewSizes(widget);
  if (picked && offered.includes(picked)) return picked;
  if (placed && offered.includes(placed)) return placed;
  return offered.includes(widget.defaultSize) ? widget.defaultSize : offered[0];
}

/** Until the preview section has been measured: its title row, box padding and gaps around the stage. */
export const DEFAULT_PREVIEW_CHROME = 96;
/** The chat never gets less than this; the column scrolls instead. */
export const CHAT_MIN_HEIGHT = 200;
/** In a short column the preview shrinks to this at the least. */
export const MIN_STAGE_HEIGHT = 120;

/**
 * Height of the preview stage for a size in a column of this height, where `chrome` is what the preview section
 * takes besides the stage (measured, so an approval notice or a taller header counts). The stage takes the
 * widget's own height at that size (the panel edit view's preview box, so 4x4 is square and taller than 2x2
 * and 4x2), never more than leaves the chat its minimum. A column height of 0 means unmeasured: no cap.
 */
export function previewStageHeight(size: string, columnHeight: number, chrome: number = DEFAULT_PREVIEW_CHROME): number {
  const span = sizeToSpan(size);
  const natural = previewFit(span.cols, span.rows).height;
  if (columnHeight <= 0) return natural;
  return Math.max(MIN_STAGE_HEIGHT, Math.min(natural, columnHeight - chrome - CHAT_MIN_HEIGHT));
}
