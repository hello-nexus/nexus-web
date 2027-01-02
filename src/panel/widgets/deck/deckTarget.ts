// Target-agnostic binding for the shared Deck editor (DeckEditor.tsx): a
// physical Stream Deck instance and a widget instance both edit through this
// one DeckTarget shape, so the grid + inspector never branch on which kind of
// instance is editing it.
import type { DeckPresetFull } from '../../../api/deck';
import type { DeckAction, DeckConfig, DeckDial, DeckSlot, DeckTitleStyle } from './types';
import { deckSlotAt, panelPageOwner, panelPageTarget, withoutTakenPanelPage, type DeckKeyLocation } from './deckPanelPageKeys';
import {
  addPage, countConfiguredDials, dialsShared, hasKeptDials, setDialsShared, syncSharedDials, countConfiguredSlots, removePage, resolveViewDials, resolveViewSlots, swapDialsAt, swapSlots, updateDialAt, updateSlotAt, fitToGridWithOrigins, mapGotoTargets, MAX_DECK_PAGES,
  type DepthCount, type FittedSlotOrigin, type PageKeysOff,
} from './deckLayout';

export interface DeckTarget {
  kind: 'widget' | 'physical';
  /** The INSTANCE's own grid (a widget's size, or the physical deck's key
   *  layout) - what the user is actually looking at, not the preset's
   *  authored size. */
  cols: number;
  rows: number;
  /** Root-level slot count for this instance's grid. */
  keyCount: number;
  /** The FITTED projection of the active preset onto this instance's grid
   *  (deckLayout.ts's fitToGrid) - editing always happens against this, the
   *  same view the hardware/widget renders, never the pre-fit authored grid
   *  directly. A slot with `auto: true` is a synthesized page-nav key and is
   *  read-only: updateSlot/swapSlots silently ignore it. */
  config: DeckConfig;
  updateSlot(page: number, folderPath: readonly number[], slotIndex: number, next: DeckSlot): void;
  /** Writes a Panel page key and hands the key that already had its page this key's previous target (no page if it had none). */
  swapPanelPage(page: number, folderPath: readonly number[], slotIndex: number, next: DeckSlot, ownPanelId?: string): void;
  swapSlots(page: number, folderPath: readonly number[], from: number, to: number): void;
  /** Dial count of this instance (0 for a widget or a deck without dials). */
  dialCount: number;
  /** A folder without its own dials writes a copy of the enclosing level's set. */
  updateDial(page: number, folderPath: readonly number[], dialIndex: number, next: DeckDial): void;
  swapDials(page: number, folderPath: readonly number[], from: number, to: number): void;
  /**
   * Appends a new empty page to the AUTHORED preset and returns the fitted
   * index of its first chunk (adding it re-chunks the old last page, so the
   * new page is not at the old fitted count), or -1 at the page cap.
   */
  addPage(): number;
  /**
   * Per AUTHORED page, the fitted index of its first chunk. A goto key edited
   * through this target speaks fitted indices (what the deck shows); updateSlot
   * maps them back to authored pages before saving.
   */
  authoredPageStarts: number[];
  /**
   * Removes the authored page that produced fitted page `page` (removing any
   * of its overflow chunks removes the whole authored page) and returns the
   * fitted page index to select next, taken from the layout AFTER the removal:
   * the last chunk of the preceding authored page, never one still inside the
   * group just removed.
   */
  removePage(page: number): number;
  /**
   * Configured item count (keys plus dials; deckLayout.ts's
   * countConfiguredSlots and countConfiguredDials, the same definition
   * pageHasContent uses) of the AUTHORED page that
   * `removePage(page)` would delete, leaving out shared dial copies (only
   * its kept dials count while dials are shared). Above 0 gates the remove
   * confirm - on an overflow-chunked page this can
   * exceed what's visible in the one fitted chunk `page` shows, since
   * removing any of its chunks removes the whole authored page.
   */
  removePageKeyCount(page: number): number;
  /**
   * Number of AUTHORED pages (never the fitted/chunked count) - a single
   * authored page can chunk into several fitted ones, and only the authored
   * count says whether there is anything left to remove.
   */
  authoredPageCount: number;
  /** Deck-wide default title style seeded onto newly bound keys. */
  setTitleDefault(next: DeckTitleStyle | undefined): void;
  /** Same dials on every page (a physical deck with dials); false for widgets. */
  dialsShared: boolean;
  /** Some page's own dials are set aside while page 1's are shared. */
  hasKeptDials: boolean;
  setDialsShared(shared: boolean): void;
  /** The preset being edited; set by makePresetDeckTarget. */
  presetId?: string;
}

/**
 * How many editable slots a folder level holds for this target. The touch
 * widget shows the same count at every depth (Back is an overlay, not a
 * grid cell - see DeckWidget). A physical deck reserves its top-left key as
 * Back at every folder depth >= 1, so nested levels hold one fewer slot.
 */
export function slotCountAtDepth(target: Pick<DeckTarget, 'kind' | 'keyCount'>, depth: number): number {
  if (target.kind === 'widget') return target.keyCount;
  return depth === 0 ? target.keyCount : Math.max(0, target.keyCount - 1);
}

function depthCount(target: Pick<DeckTarget, 'kind' | 'keyCount'>): DepthCount {
  return (depth: number) => slotCountAtDepth(target, depth);
}

/** Slots shown for a page + folder path, resolved against a target's per-depth counts. */
export function resolveTargetView(target: DeckTarget, page: number, folderPath: readonly number[]): DeckSlot[] | null {
  return resolveViewSlots(target.config, page, folderPath, depthCount(target));
}

/** Dials shown for a page + folder path (a folder without its own keeps the enclosing level's). */
export function resolveTargetDials(target: Pick<DeckTarget, 'config' | 'dialCount'>, page: number, folderPath: readonly number[]): DeckDial[] {
  return resolveViewDials(target.config, page, folderPath, target.dialCount);
}

/**
 * Root-level authored depth-count: the AUTHORED page's own key count (grown
 * to the instance's fitted key count on the rare case a small preset is
 * viewed on a bigger instance, so a blank cell past the preset's own
 * declared size is still a real, writable authored slot). Folder depths
 * still use the fitted capacity (unchanged from before this instance edited
 * the fitted view - folders never paginate, so their capacity was already a
 * render-time-target concept, not an authored one).
 */
function authoredDepthCount(fitted: Pick<DeckTarget, 'kind' | 'keyCount'>, authoredRootCount: number): DepthCount {
  return (depth: number) => (depth === 0 ? authoredRootCount : slotCountAtDepth(fitted, depth));
}

/**
 * Editing target for a deck instance: the FITTED projection of the active
 * preset onto `instanceGrid` (what the user physically sees - a hardware key,
 * or a widget tile), read via `config`. Writes translate the fitted (page,
 * slotIndex) touched back to the authored preset's own (page, slotIndex)
 * through fitToGridWithOrigins's map before saving; a synthesized nav key
 * (`auto: true`) has no authored origin and is silently read-only.
 */
export function makePresetDeckTarget(
  presetIn: DeckPresetFull,
  instanceGrid: { cols: number; rows: number; dials?: number; pageNav?: boolean; pageKeysOff?: PageKeysOff },
  kind: 'widget' | 'physical',
  save: (next: DeckConfig) => void,
): DeckTarget {
  // A slot entry can go missing entirely (a prior out-of-bounds write left a
  // hole - see the authoredCountFor comment below); treat a hole as an empty
  // slot instead of letting it throw deeper in fitToGridWithOrigins.
  const preset: DeckPresetFull = {
    ...presetIn,
    deck: { ...presetIn.deck, pages: presetIn.deck.pages.map(p => ({ ...p, slots: p.slots.map(s => s ?? {}) })) },
  };
  const authoredKeyCount = preset.cols * preset.rows;
  const fitted = fitToGridWithOrigins(
    { cols: preset.cols, rows: preset.rows, deck: preset.deck },
    { cols: instanceGrid.cols, rows: instanceGrid.rows, kind, pageNav: instanceGrid.pageNav, pageKeysOff: instanceGrid.pageKeysOff },
  );
  const target: Pick<DeckTarget, 'kind' | 'keyCount'> = { kind, keyCount: instanceGrid.cols * instanceGrid.rows };

  const rootOriginAt = (page: number, index: number): FittedSlotOrigin | undefined => fitted.origins[page]?.[index];

  // The root level must reach whichever authored slot index THIS write
  // targets - a closing overflow chunk's blank cells carry origins past
  // authoredKeyCount (they're room to grow the authored page, not real
  // content yet), so a count fixed at authoredKeyCount silently drops
  // (updateSlot) or writes past the array end (swapSlots, corrupting the
  // saved deck with sparse holes) a write to one of them.
  const authoredCountFor = (...rootIndices: number[]) =>
    authoredDepthCount(target, Math.max(authoredKeyCount, target.keyCount, ...rootIndices.map(i => i + 1)));

  // The inspector edits the fitted slot, whose goto targets are fitted page
  // indices; the stored preset holds authored page indices.
  const toAuthoredGoto = (slot: DeckSlot): DeckSlot =>
    mapGotoTargets([slot], t => fitted.pageOrigins[t] ?? t)[0];

  const authoredKeyAt = (page: number, folderPath: readonly number[], slotIndex: number): DeckKeyLocation | null => {
    const origin = rootOriginAt(page, folderPath.length === 0 ? slotIndex : folderPath[0]);
    if (!origin || origin.kind === 'auto') return null;
    return folderPath.length === 0
      ? { page: origin.page, folderPath: [], slot: origin.slotIndex }
      : { page: origin.page, folderPath: [origin.slotIndex, ...folderPath.slice(1)], slot: slotIndex };
  };
  const writeKey = (deck: DeckConfig, at: DeckKeyLocation, slot: DeckSlot) =>
    updateSlotAt(deck, at.page, at.folderPath, at.slot, slot, authoredCountFor(at.folderPath[0] ?? at.slot));

  const dialCount = instanceGrid.dials ?? 0;
  // Decided by the deck, not this instance: a widget or dial-less deck can edit a preset a dial deck also shows.
  const shared = dialsShared(preset.deck);
  // The first dial write saves the choice, so a deck read as per page never turns shared when its pages come to match.
  const stamp = (deck: DeckConfig): DeckConfig => (deck.dialsPerPage === undefined ? { ...deck, dialsPerPage: !shared } : deck);
  // A root-level dial write lands on every page while the deck shares its dials.
  const saveDials = (next: DeckConfig, authoredPage: number, authoredFolderPath: readonly number[]) =>
    save(shared && authoredFolderPath.length === 0 ? syncSharedDials(next, authoredPage) : stamp(next));
  // Dials live on the authored page a fitted chunk came from (every chunk carries the same set).
  const dialPathFor = (page: number, folderPath: readonly number[]): { authoredPage: number; authoredFolderPath: number[] } | null => {
    if (folderPath.length === 0) return { authoredPage: fitted.pageOrigins[page] ?? 0, authoredFolderPath: [] };
    const origin = rootOriginAt(page, folderPath[0]);
    if (!origin || origin.kind === 'auto') return null;
    return { authoredPage: origin.page, authoredFolderPath: [origin.slotIndex, ...folderPath.slice(1)] };
  };

  return {
    kind,
    cols: instanceGrid.cols,
    rows: instanceGrid.rows,
    keyCount: target.keyCount,
    config: fitted.config,
    updateSlot(page, folderPath, slotIndex, next) {
      const at = authoredKeyAt(page, folderPath, slotIndex);
      if (!at) return;
      save(writeKey(preset.deck, at, withoutTakenPanelPage(preset.deck, at, toAuthoredGoto(next))));
    },
    swapPanelPage(page, folderPath, slotIndex, next, ownPanelId) {
      const at = authoredKeyAt(page, folderPath, slotIndex);
      if (!at) return;
      const target = panelPageTarget(next.action, ownPanelId);
      const owner = target ? panelPageOwner(preset.deck, target, at, ownPanelId) : null;
      let deck = preset.deck;
      if (owner?.slot.action?.type === 'panelPage') {
        const previous = deckSlotAt(preset.deck, at)?.action;
        const handBack: DeckAction = previous?.type === 'panelPage' && previous.op === 'goto' && previous.pageId
          ? { type: 'panelPage', op: 'goto', ...(previous.deviceId ? { deviceId: previous.deviceId } : {}), pageId: previous.pageId }
          : { ...owner.slot.action, op: 'goto', pageId: '' };
        deck = writeKey(deck, owner.at, { ...owner.slot, action: handBack });
      }
      save(writeKey(deck, at, next));
    },
    swapSlots(page, folderPath, from, to) {
      const rootFrom = folderPath.length === 0 ? from : folderPath[0];
      const origin = rootOriginAt(page, rootFrom);
      if (!origin || origin.kind === 'auto') return;
      if (folderPath.length === 0) {
        const toOrigin = rootOriginAt(page, to);
        if (!toOrigin || toOrigin.kind === 'auto') return;
        const nextConfig = swapSlots(preset.deck, origin.page, [], origin.slotIndex, toOrigin.slotIndex, authoredCountFor(origin.slotIndex, toOrigin.slotIndex));
        if (nextConfig !== preset.deck) save(nextConfig);
        return;
      }
      const authoredFolderPath = [origin.slotIndex, ...folderPath.slice(1)];
      const nextConfig = swapSlots(preset.deck, origin.page, authoredFolderPath, from, to, authoredCountFor(origin.slotIndex));
      if (nextConfig !== preset.deck) save(nextConfig);
    },
    dialCount,
    updateDial(page, folderPath, dialIndex, next) {
      const at = dialPathFor(page, folderPath);
      if (!at || dialIndex < 0 || dialIndex >= dialCount) return;
      saveDials(updateDialAt(preset.deck, at.authoredPage, at.authoredFolderPath, dialIndex, next, dialCount), at.authoredPage, at.authoredFolderPath);
    },
    swapDials(page, folderPath, from, to) {
      const at = dialPathFor(page, folderPath);
      if (!at || from < 0 || to < 0 || from >= dialCount || to >= dialCount) return;
      const nextConfig = swapDialsAt(preset.deck, at.authoredPage, at.authoredFolderPath, from, to, dialCount);
      if (nextConfig !== preset.deck) saveDials(nextConfig, at.authoredPage, at.authoredFolderPath);
    },
    addPage() {
      if (preset.deck.pages.length >= MAX_DECK_PAGES) return -1;
      const added = addPage(preset.deck, shared);
      const nextDeck = added !== preset.deck && preset.deck.pages.some(p => p.dials) ? stamp(added) : added;
      save(nextDeck);
      const after = fitToGridWithOrigins({ cols: preset.cols, rows: preset.rows, deck: nextDeck }, { cols: instanceGrid.cols, rows: instanceGrid.rows, kind, pageNav: instanceGrid.pageNav, pageKeysOff: instanceGrid.pageKeysOff });
      return after.pageStarts[nextDeck.pages.length - 1] ?? 0;
    },
    authoredPageStarts: fitted.pageStarts,
    removePage(page) {
      const authoredPage = fitted.pageOrigins[page] ?? 0;
      const nextDeck = removePage(preset.deck, authoredPage);
      save(nextDeck);
      if (nextDeck === preset.deck) return page;
      const after = fitToGridWithOrigins({ cols: preset.cols, rows: preset.rows, deck: nextDeck }, { cols: instanceGrid.cols, rows: instanceGrid.rows, kind, pageNav: instanceGrid.pageNav, pageKeysOff: instanceGrid.pageKeysOff });
      // Removing the first authored page lands on the new first page's first chunk; otherwise on the last chunk of the page before it.
      const previous = authoredPage === 0 ? 0 : after.pageOrigins.lastIndexOf(authoredPage - 1);
      return Math.min(Math.max(0, previous), after.config.pages.length - 1);
    },
    removePageKeyCount(page) {
      const authoredPage = fitted.pageOrigins[page] ?? 0;
      const authored = preset.deck.pages[authoredPage];
      return countConfiguredSlots(authored?.slots ?? []) + countConfiguredDials(shared ? authored?.keptDials : authored?.dials);
    },
    authoredPageCount: preset.deck.pages.length,
    setTitleDefault(next) {
      save({ ...preset.deck, defaultTitleStyle: next });
    },
    dialsShared: dialCount > 0 && shared,
    hasKeptDials: dialCount > 0 && shared && hasKeptDials(preset.deck),
    setDialsShared(next) {
      if (dialCount > 0 && next !== shared) save(setDialsShared(preset.deck, next));
    },
    presetId: preset.id,
  };
}

/**
 * Slot path for one index within a folder view: the dot-joined index-chain
 * grammar DeckConfigNavigation.ParseSlotPath/BuildSlotPath define ("3",
 * "2.1.5") - the live-tile frame map (DeckGrid's liveTiles) keys off it.
 */
export function slotPathAt(folderPath: readonly number[], index: number): string {
  return [...folderPath, index].join('.');
}
