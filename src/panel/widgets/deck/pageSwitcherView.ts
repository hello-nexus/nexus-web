import type { PanelPage } from '../../types';
import type { DeckSlot } from './types';

export interface PageSwitcherPageKey {
  kind: 'page';
  page: PanelPage;
  pageIndex: number;
  active: boolean;
}

export interface PageSwitcherExtraKey {
  kind: 'extra';
  extraIndex: number;
  slot: DeckSlot;
}

export interface PageSwitcherNavNextKey {
  kind: 'navNext';
}

export interface PageSwitcherNavPrevKey {
  kind: 'navPrev';
}

export type PageSwitcherViewKey =
  | PageSwitcherPageKey
  | PageSwitcherExtraKey
  | PageSwitcherNavNextKey
  | PageSwitcherNavPrevKey;

/** One switcher page's keys in grid order (index 0 = top-left). */
export type PageSwitcherViewPage = PageSwitcherViewKey[];

const NAV_NEXT: PageSwitcherNavNextKey = { kind: 'navNext' };
const NAV_PREV: PageSwitcherNavPrevKey = { kind: 'navPrev' };

function fillWithExtra(
  keys: readonly PageSwitcherViewKey[],
  count: number,
  extraSlots: readonly DeckSlot[],
): PageSwitcherViewKey[] {
  const out = keys.slice(0, count);
  let extraIndex = 0;
  while (out.length < count) {
    out.push({ kind: 'extra', extraIndex, slot: extraSlots[extraIndex] ?? {} });
    extraIndex++;
  }
  return out;
}

/**
 * Lays panel pages in page order onto a cols x rows Deck grid, leaving
 * remaining keys free for user-assigned actions (`extraSlots`). When there are
 * more panel pages than keys (and keyCount >= 3), paginates with synthesized
 * navNext/navPrev keys matching recentAppsView.ts; remaining free keys sit
 * after the final panel page on the last switcher page.
 */
export function buildPageSwitcherView(
  pages: readonly PanelPage[],
  activePageId: string | null | undefined,
  extraSlots: readonly DeckSlot[],
  cols: number,
  rows: number,
): PageSwitcherViewPage[] {
  const keyCount = cols * rows;
  if (keyCount <= 0) return [[]];

  const entries: PageSwitcherPageKey[] = pages.map((page, pageIndex) => ({
    kind: 'page',
    page,
    pageIndex,
    active: !!activePageId && page.id === activePageId,
  }));

  if (entries.length <= keyCount || keyCount < 3) {
    return [fillWithExtra(entries, keyCount, extraSlots)];
  }

  const viewPages: PageSwitcherViewPage[] = [[...entries.slice(0, keyCount - 1), NAV_NEXT]];
  let idx = keyCount - 1;
  while (idx < entries.length) {
    const remaining = entries.length - idx;
    if (remaining <= keyCount - 1) {
      viewPages.push(fillWithExtra([NAV_PREV, ...entries.slice(idx)], keyCount, extraSlots));
      break;
    }
    const chunk = entries.slice(idx, idx + (keyCount - 2));
    viewPages.push([NAV_PREV, ...chunk, NAV_NEXT]);
    idx += chunk.length;
  }
  return viewPages;
}

/** Switcher page index containing `activePageId`, or -1 when not present. */
export function switcherPageForActivePage(
  viewPages: readonly PageSwitcherViewPage[],
  activePageId: string | null | undefined,
): number {
  if (!activePageId) return -1;
  return viewPages.findIndex(vp => vp.some(k => k.kind === 'page' && k.page.id === activePageId));
}

/** How many free extra keys exist on the final switcher page. */
export function countPageSwitcherExtraKeys(viewPages: readonly PageSwitcherViewPage[]): number {
  const last = viewPages[viewPages.length - 1];
  if (!last) return 0;
  let count = 0;
  for (const key of last) {
    if (key.kind === 'extra') count++;
  }
  return count;
}
