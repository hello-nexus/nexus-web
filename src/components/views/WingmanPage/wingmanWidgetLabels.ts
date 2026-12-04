import type { WingmanWidget } from '../../../api/wingmanWidgets';

/** Widgets with an internet host waiting for the user's approval. */
export function widgetsAwaitingApproval(widgets: readonly WingmanWidget[]): WingmanWidget[] {
  return widgets.filter(w => w.pending.hosts.length > 0);
}
