import { useCallback, useEffect, useRef, useState } from 'react';
import type { PanelLayout } from '../types';
import { BLANK_PAGE_ID } from './panelLayoutOps';

/** Whether `next` holds the same pages as `prev` in another order. */
function isReorder(prev: readonly string[], next: readonly string[]): boolean {
  return prev.length === next.length && prev.some((id, i) => id !== next[i]) && prev.every(id => next.includes(id));
}

// Owns the active page index and keeps it in sync with layout.activePageId so
// the device-page preview, the on-device panel, and sibling tabs track the same
// page. Also exposes refs the dnd handlers + collision detector read without
// re-subscribing.
export function usePageSync(params: {
  loaded: boolean;
  kioskBehavior: boolean;
  paginatedLayout: PanelLayout;
  layout: PanelLayout;
  setLayout: (next: PanelLayout) => void;
  pageCount: number;
  pageDragging: boolean;
  // Rendered index of the trailing blank page, -1 when none is rendered.
  blankPageIndex: number;
  // Ids of the pages actually rendered, when some stored pages are hidden (Restricted mode drops empty ones). Indexes then map against these.
  shownPageIds?: readonly string[];
}) {
  const { loaded, kioskBehavior, paginatedLayout, layout, setLayout, pageCount, pageDragging, blankPageIndex, shownPageIds } = params;
  const [activePageIndex, setActivePageIndex] = useState(0);
  useEffect(() => {
    if (activePageIndex > pageCount - 1) setActivePageIndex(pageCount - 1);
  }, [activePageIndex, pageCount]);
  // Read in dnd handlers (edge-advance) without restarting the pointermove
  // subscription on every page change.
  const pageCountRef = useRef(pageCount);
  useEffect(() => { pageCountRef.current = pageCount; }, [pageCount]);
  // Active page index mirrored to a ref so the once-built collision detector
  // reads it without rebuilding. The detector locks the snap target to this
  // page; the pager's edge-advance dwell handles cross-page navigation, so
  // the snap never picks a cell on another page from a drifting rect.
  const activePageIndexRef = useRef(activePageIndex);
  useEffect(() => { activePageIndexRef.current = activePageIndex; }, [activePageIndex]);

  // --- Current-page sync via layout.activePageId ---------------------------
  // The active page rides in the layout so the device-page preview, the
  // on-device panel, and sibling tabs track the same page (propagated by the
  // panel/device refetch path, same as widget moves). Page changes never
  // survive a relaunch: a fresh panel start shows the first page.
  //
  // Honoring an external page (effect below) and persisting a local page
  // (handlePageChange) are kept strictly apart. An earlier version reacted to
  // activePageIndex with a *write* effect; because setActivePageIndex hadn't
  // applied yet in the same commit, that effect read the stale index and wrote
  // the previous page back, ping-ponging the two effects. The persist now
  // lives at the pager's onActiveChange, which fires only on a user swipe and
  // carries the new index explicitly, so no effect both reads the index and
  // writes the layout from it.
  const pageBootRef = useRef(false);
  const lastSeenPageIdRef = useRef<string | undefined>(undefined);
  const lastPageIdsRef = useRef<readonly string[]>([]);
  const shownPageIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!loaded || pageDragging) return;
    const pages = paginatedLayout.pages;
    if (pages.length === 0) return;
    const ids = shownPageIds ?? pages.map(p => p.id);
    const shownBefore = isReorder(lastPageIdsRef.current, ids) ? shownPageIdRef.current : undefined;
    lastPageIdsRef.current = ids;
    shownPageIdRef.current = ids[activePageIndex];
    // A stored blank page resolves to the last rendered page: the blank page
    // itself, or the last page where none renders.
    const indexOf = (id: string) => (id === BLANK_PAGE_ID
      ? (blankPageIndex >= 0 ? blankPageIndex : pages.length - 1)
      : shownPageIds ? shownPageIds.indexOf(id) : pages.findIndex(p => p.id === id));
    if (!pageBootRef.current) {
      pageBootRef.current = true;
      if (kioskBehavior && (pages.length > 1 || layout.activePageId === BLANK_PAGE_ID)) {
        // Fresh panel start: show the first page and clear any page the last
        // session left in the record.
        lastSeenPageIdRef.current = pages[0].id;
        if (activePageIndex !== 0) setActivePageIndex(0);
        if (layout.activePageId !== pages[0].id) setLayout({ ...layout, activePageId: pages[0].id });
      } else {
        // Viewer (device-page preview / simulator) or single-page kiosk: adopt
        // whatever page the record already points at.
        lastSeenPageIdRef.current = layout.activePageId;
        const idx = layout.activePageId ? indexOf(layout.activePageId) : 0;
        if (idx > 0 && idx !== activePageIndex) setActivePageIndex(idx);
      }
      return;
    }
    // Post-boot: honor a page change pushed from another client. After a pure
    // reorder keep the page on screen; activePageId lags behind it after a drag.
    const pushed = layout.activePageId !== lastSeenPageIdRef.current ? layout.activePageId : undefined;
    if (pushed) lastSeenPageIdRef.current = pushed;
    const target = pushed ?? shownBefore;
    if (!target) return;
    const idx = indexOf(target);
    if (idx >= 0 && idx !== activePageIndex) setActivePageIndex(idx);
  }, [loaded, kioskBehavior, paginatedLayout, layout, pageDragging, activePageIndex, setLayout, blankPageIndex, shownPageIds]);

  // Persist a user-driven page change into the layout so other clients follow,
  // and mark it seen so the honor effect won't echo it back.
  const storePage = useCallback((idx: number) => {
    const pages = shownPageIds ? shownPageIds.map(id => ({ id })) : paginatedLayout.pages;
    if (pages.length <= 1 && blankPageIndex < 0) return;
    const id = idx === blankPageIndex ? BLANK_PAGE_ID : pages[Math.min(Math.max(idx, 0), pages.length - 1)]?.id;
    if (!id) return;
    lastSeenPageIdRef.current = id;
    if (layout.activePageId !== id) setLayout({ ...layout, activePageId: id });
  }, [paginatedLayout, layout, setLayout, blankPageIndex, shownPageIds]);

  // A swipe carries the new index from the pager so it never reads a stale render value.
  const handlePageChange = useCallback((idx: number) => {
    setActivePageIndex(idx);
    storePage(idx);
  }, [storePage]);

  // Edge-advance moves only the local index; a drag that ends without a drop stores the page it left on screen.
  const dragStartIndexRef = useRef<number | null>(null);
  useEffect(() => {
    if (pageDragging) {
      dragStartIndexRef.current ??= activePageIndex;
      return;
    }
    const start = dragStartIndexRef.current;
    dragStartIndexRef.current = null;
    if (loaded && start !== null && start !== activePageIndex) storePage(activePageIndex);
  }, [pageDragging, activePageIndex, loaded, storePage]);

  return { activePageIndex, setActivePageIndex, activePageIndexRef, pageCountRef, handlePageChange };
}
