import type { ScanItem, ScanItemKind } from '../../../../api/wingmanScan';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** An installed product reads as an app even when it also runs a service; among the rest the strongest kind leads. */
const KIND_ORDER: readonly ScanItemKind[] = ['app', 'store-app', 'service', 'task', 'process', 'startup'];

/** True for a task, service, background process or startup entry: its own name is a technical label, not a product. */
export const isTechnical = (item: ScanItem): boolean => !item.kinds.some(k => k === 'app' || k === 'store-app');

/** A plain sentence for what kind of thing this is, from its kind and publisher only. */
export function plainDescription(item: ScanItem, t: Translate): string {
  const kind = KIND_ORDER.find(k => item.kinds.includes(k)) ?? 'app';
  const publisher = item.publisher.trim();
  return publisher ? t(`wingman.scan.describe.${kind}`, { publisher }) : t(`wingman.scan.describe.${kind}.unknown`);
}

export interface ItemLabel {
  /** What the row leads with: the product name, or for a technical item its plain description. */
  title: string;
  /** The technical name, shown small under the title; null when the name is the title. */
  tech: string | null;
  /** The line under the title; empty when there is nothing more to say. */
  detail: string;
}

/** The lines a novice reads for an item: a product keeps its name, a technical item leads with what it is. `status` is a line for a pending or local item. */
export function itemLabel(item: ScanItem, t: Translate, status = ''): ItemLabel {
  if (!isTechnical(item)) return { title: item.name, tech: null, detail: item.ai?.what ?? (status || plainDescription(item, t)) };
  const what = item.ai?.what;
  return { title: what ?? plainDescription(item, t), tech: item.name, detail: what ? '' : status };
}

/** What each item is called in a list that has no room for the technical name: key to title. */
export const titleMap = (items: readonly ScanItem[], t: Translate): Map<string, string> => new Map(items.map(i => [i.key, itemLabel(i, t).title]));
