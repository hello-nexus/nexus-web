import type { PanelConfigValue } from '../../types';

/** Config id of the master fader in `sliderOrder`; app ids are process names, which never start with '@master'. */
export const MASTER_SLIDER_ID = '@master';

/** Ids in the saved order; ids the order has never seen keep their incoming order, after it. */
export function orderSliders(ids: string[], order: readonly string[]): string[] {
  if (order.length === 0) return ids;
  const rank = new Map(order.map((id, i) => [id, i]));
  const known = ids.filter(id => rank.has(id)).sort((a, b) => rank.get(a)! - rank.get(b)!);
  return [...known, ...ids.filter(id => !rank.has(id))];
}

export function readIdList(value: PanelConfigValue | undefined): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}
