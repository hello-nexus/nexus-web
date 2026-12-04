import type { WingmanAction, WingmanExchange } from '../../../api/wingman';
import { WINGMAN_WIDGET_ID_PREFIX, isWingmanWidgetId, type WingmanWidget } from '../../../api/wingmanWidgets';
import { MAX_ASK_CHARS } from './wingmanUtils';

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
