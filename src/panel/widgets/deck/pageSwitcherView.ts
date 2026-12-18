import type { PanelPage } from '../../types';

export interface PageSwitcherPageKey {
  kind: 'page';
  page: PanelPage;
  pageIndex: number;
  active: boolean;
}

export interface PageSwitcherBlankKey {
  kind: 'blank';
}

export interface PageSwitcherNavNextKey {
  kind: 'navNext';
}

export interface PageSwitcherNavPrevKey {
  kind: 'navPrev';
}

export type PageSwitcherViewKey =
  | PageSwitcherPageKey
  | PageSwitcherBlankKey
  | PageSwitcherNavNextKey
  | PageSwitcherNavPrevKey;

/** One switcher page's keys in grid order (index 0 = top-left). */
export type PageSwitcherViewPage = PageSwitcherViewKey[];

const BLANK: PageSwitcherBlankKey = { kind: 'blank' };
const NAV_NEXT: PageSwitcherNavNextKey = { kind: 'navNext' };
const NAV_PREV: PageSwitcherNavPrevKey = { kind: 'navPrev' };

function padBlank(keys: readonly PageSwitcherViewKey[], count: number): PageSwitcherViewKey[] {
  const out = keys.slice(0, count);
  while (out.length < count) out.push(BLANK);
  return out;
}

/**
 * Lays panel pages in page order onto a cols x rows Deck grid. Unused trailing
 * slots stay blank (no icon, no action). When there are more panel pages than
 * keys (and keyCount >= 3), paginates with synthesized navNext/navPrev keys
 * matching recentAppsView.ts.
 */
export function buildPageSwitcherView(
  pages: readonly PanelPage[],
  activePageId: string | null | undefined,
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
    return [padBlank(entries, keyCount)];
  }

  const viewPages: PageSwitcherViewPage[] = [[...entries.slice(0, keyCount - 1), NAV_NEXT]];
  let idx = keyCount - 1;
  while (idx < entries.length) {
    const remaining = entries.length - idx;
    if (remaining <= keyCount - 1) {
      viewPages.push(padBlank([NAV_PREV, ...entries.slice(idx)], keyCount));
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
