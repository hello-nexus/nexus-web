import type { WingmanAction, WingmanExchange } from '../../../api/wingman';
import { WINGMAN_WIDGET_ID_PREFIX, isWingmanWidgetId, type WingmanWidget } from '../../../api/wingmanWidgets';
import { typeForMarketplace } from '../../../widgets/marketplaceRegistry';
import { wingmanWidgetSizes } from '../../../widgets/wingmanSizes';
import type { PanelLayout } from '../../../panel/types';
import { MAX_ASK_CHARS } from './wingmanUtils';
import { sizeToSpan } from '../../../panel/engine/grid';
import { previewFit } from '../../../panel/widgets/common/widgetPreviewFit';

type T = (key: string, params?: Record<string, string | number>) => string;

/** MCP tools that write a widget; the exchange that ran one made or last changed it. */
const AUTHOR_TOOLS: ReadonlySet<string> = new Set(['create_widget', 'update_widget']);

// The write tools answer with the written widget's id right after "ok" (`{"ok":true,"id":"..."`), and the recorded
// summary keeps that start even when it is cut short, so the id is read from there rather than guessed from args.
const SUMMARY_ID = /"id"\s*:\s*"([^"]+)"/;

function writtenId(action: WingmanAction): string | null {
  const fromSummary = SUMMARY_ID.exec(action.summary)?.[1];
  if (fromSummary) return fromSummary;
  // create_widget takes an optional slug and update_widget the full id.
  const arg = action.args.id;
  if (typeof arg !== 'string' || arg === '') return null;
  return isWingmanWidgetId(arg) ? arg : WINGMAN_WIDGET_ID_PREFIX + arg;
}

/** Newest exchange that made or changed each widget, by widget id, matched exactly. */
export function widgetExchangeIds(exchanges: readonly WingmanExchange[], widgets: readonly WingmanWidget[]): Map<string, string> {
  const known = new Set(widgets.map(w => w.id));
  const out = new Map<string, string>();
  for (const exchange of exchanges) {
    for (const action of exchange.actions) {
      if (!action.ok || !AUTHOR_TOOLS.has(action.tool)) continue;
      const id = writtenId(action);
      if (id !== null && known.has(id)) out.set(id, exchange.id);
    }
  }
  return out;
}

/** Newest first by the exchange that made or changed the widget; widgets with no known exchange follow in service order. */
export function orderWidgets(widgets: readonly WingmanWidget[], exchanges: readonly WingmanExchange[], exchangeIds: ReadonlyMap<string, string>): WingmanWidget[] {
  const position = new Map(exchanges.map((e, i) => [e.id, i]));
  const rank = (w: WingmanWidget) => position.get(exchangeIds.get(w.id) ?? '') ?? -1;
  return widgets.map((w, i) => ({ w, i })).sort((a, b) => rank(b.w) - rank(a.w) || a.i - b.i).map(x => x.w);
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
