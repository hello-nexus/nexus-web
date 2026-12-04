import type { WingmanExchange } from '../../../api/wingman';
import type { WingmanWidget } from '../../../api/wingmanWidgets';
import { MAX_ASK_CHARS } from './wingmanUtils';

type T = (key: string, params?: Record<string, string | number>) => string;

/** MCP tools that write a widget; the exchange that ran one made or last changed it. */
const AUTHOR_TOOLS: ReadonlySet<string> = new Set(['create_widget', 'update_widget']);

/** Newest exchange that made or changed each widget, by widget id. */
export function widgetExchangeIds(exchanges: readonly WingmanExchange[], widgets: readonly WingmanWidget[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const exchange of exchanges) {
    for (const action of exchange.actions) {
      if (!action.ok || !AUTHOR_TOOLS.has(action.tool)) continue;
      const haystack = `${JSON.stringify(action.args)} ${action.summary}`;
      const name = typeof action.args.name === 'string' ? action.args.name : null;
      for (const widget of widgets) {
        if (haystack.includes(widget.id) || (name !== null && name === widget.name)) out.set(widget.id, exchange.id);
      }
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
