import { dialHasContent } from './deckDials';
import type { PanelWidgetSize } from '../../types';
import type { DeckAction, DeckConfig, DeckDial, DeckMonitoringStyle, DeckPage, DeckSlot } from './types';

export interface InnerGrid { cols: number; rows: number; count: number; }

/** Inner icon-grid dimensions for a widget size. */
export function innerGridForSize(size: PanelWidgetSize | string): InnerGrid {
  switch (size) {
    case '4x4': return { cols: 4, rows: 4, count: 16 };
    case '4x1': return { cols: 4, rows: 1, count: 4 };
    case '4x2': return { cols: 4, rows: 2, count: 8 };
    case '2x4': return { cols: 2, rows: 4, count: 8 };
    case '2x2':
    default: return { cols: 2, rows: 2, count: 4 };
  }
}

export function emptyDeck(): DeckConfig {
  return { pages: [{ slots: [] }] };
}

// A persisted text action may still carry a `paste` key the type no longer
// declares. Strip it wherever it appears (a top-level slot, a folder, a
// sequence step, or a toggle branch) so an unrelated edit elsewhere in the
// config never round-trips it back out through the preset's whole-tree save.
function stripLegacyTextPaste(action: DeckAction): DeckAction {
  if (action.type === 'text' && 'paste' in action) {
    const rest = { ...action } as DeckAction & { paste?: unknown };
    delete rest.paste;
    return rest as DeckAction;
  }
  if (action.type === 'sequence') {
    return { ...action, steps: action.steps.map(step => ({ ...step, action: stripLegacyTextPaste(step.action) })) };
  }
  if (action.type === 'toggle') {
    return { ...action, on: stripLegacyTextPaste(action.on), off: stripLegacyTextPaste(action.off) };
  }
  return action;
}

// 'radial' was replaced by 'segments'; a persisted config can still carry it.
function normalizeMonitoringStyle(style: DeckMonitoringStyle): DeckMonitoringStyle {
  return (style as string) === 'radial' ? 'segments' : style;
}

// A persisted monitoring action may still carry the legacy 'radial' style
// (replaced by 'segments'); map it forward wherever it appears, same
// recursion shape as stripLegacyTextPaste.
function normalizeLegacyMonitoringStyle(action: DeckAction): DeckAction {
  if (action.type === 'monitoring') {
    const style = normalizeMonitoringStyle(action.style);
    return style === action.style ? action : { ...action, style };
  }
  if (action.type === 'sequence') {
    return { ...action, steps: action.steps.map(step => ({ ...step, action: normalizeLegacyMonitoringStyle(step.action) })) };
  }
  if (action.type === 'toggle') {
    return { ...action, on: normalizeLegacyMonitoringStyle(action.on), off: normalizeLegacyMonitoringStyle(action.off) };
  }
  return action;
}

function stripLegacySlot(slot: DeckSlot): DeckSlot {
  if (slot.action) return { ...slot, action: normalizeLegacyMonitoringStyle(stripLegacyTextPaste(slot.action)) };
  if (slot.folder) return { ...slot, folder: { ...slot.folder, slots: slot.folder.slots.map(stripLegacySlot) } };
  return slot;
}

function normalizePage(raw: unknown): DeckPage {
  if (!raw || typeof raw !== 'object') return { slots: [] };
  const slots = (raw as { slots?: unknown }).slots;
  const dials = (raw as { dials?: unknown }).dials;
  const keptDials = (raw as { keptDials?: unknown }).keptDials;
  return {
    slots: Array.isArray(slots) ? (slots as DeckSlot[]).map(stripLegacySlot) : [],
    ...(Array.isArray(dials) ? { dials: dials as DeckDial[] } : {}),
    ...(Array.isArray(keptDials) ? { keptDials: keptDials as DeckDial[] } : {}),
  };
}

/**
 * Normalizes any persisted shape into the current { pages } model. A legacy
 * single-grid config `{ slots: [...] }` (pre-pagination) becomes a single
 * page holding those slots, so every existing widget config and persisted
 * physical deck config keeps working unchanged. Neither shape present → one
 * empty page (a DeckConfig always has at least one page).
 */
export function normalizeDeckConfig(raw: unknown): DeckConfig {
  if (!raw || typeof raw !== 'object') return emptyDeck();
  const obj = raw as { pages?: unknown; slots?: unknown; defaultTitleStyle?: unknown; dialsPerPage?: unknown };
  const defaultTitleStyle = obj.defaultTitleStyle && typeof obj.defaultTitleStyle === 'object'
    ? (obj.defaultTitleStyle as DeckConfig['defaultTitleStyle'])
    : undefined;
  if (Array.isArray(obj.pages)) {
    const pages = obj.pages.map(normalizePage);
    const dialsPerPage = typeof obj.dialsPerPage === 'boolean' ? obj.dialsPerPage : undefined;
    return { pages: pages.length > 0 ? pages : [{ slots: [] }], defaultTitleStyle, ...(dialsPerPage !== undefined ? { dialsPerPage } : {}) };
  }
  if (Array.isArray(obj.slots)) {
    return { pages: [{ slots: (obj.slots as DeckSlot[]).map(stripLegacySlot) }], defaultTitleStyle };
  }
  return emptyDeck();
}

/** Pad/truncate a slot list to exactly `count` cells (empty cells = {}). */
export function padSlots(slots: readonly DeckSlot[], count: number): DeckSlot[] {
  const out = slots.slice(0, count);
  while (out.length < count) out.push({});
  return out;
}

/**
 * Pad a slot list to at least `count` cells, never discarding slots already
 * past `count` - a write against a narrower fitted/folder view than the
 * stored content must not truncate the rest of it (see updateSlotAt,
 * swapSlots, mapLevel below).
 */
function growSlots(slots: readonly DeckSlot[], count: number): DeckSlot[] {
  return padSlots(slots, Math.max(count, slots.length));
}

// A plain number applies uniformly at every folder depth (the touch widget's
// only usage). A physical Stream Deck target instead reserves a Back key at
// every folder depth >= 1, so it needs a smaller count there than at the
// root - hence the depth-indexed function form. See deckTarget.ts.
export type DepthCount = number | ((depth: number) => number);

function countAt(count: DepthCount, depth: number): number {
  return typeof count === 'function' ? count(depth) : count;
}

function pageAt(deck: DeckConfig, page: number): DeckPage {
  return deck.pages[page] ?? { slots: [] };
}

// Clamps to a real page index before an array-index write: an out-of-range
// page would otherwise assign past the end of `pages`, leaving sparse holes
// that serialize as null entries.
function clampPageIndex(deck: DeckConfig, page: number): number {
  return Math.min(Math.max(page, 0), deck.pages.length - 1);
}

/**
 * The slot list shown for a page + folder path, padded to `count`. Returns
 * null when the folder path no longer resolves (e.g. a resize removed the
 * folder) so the caller can reset the view.
 */
export function resolveViewSlots(
  deck: DeckConfig,
  page: number,
  folderPath: readonly number[],
  count: DepthCount,
): DeckSlot[] | null {
  let slots = padSlots(pageAt(deck, page).slots, countAt(count, 0));
  for (let depth = 0; depth < folderPath.length; depth++) {
    const folder = slots[folderPath[depth]]?.folder;
    if (!folder) return null;
    slots = padSlots(folder.slots, countAt(count, depth + 1));
  }
  return slots;
}

/** Pad/truncate a dial list to exactly `count` dials (empty dial = {}). */
export function padDials(dials: readonly DeckDial[], count: number): DeckDial[] {
  const out = dials.slice(0, count);
  while (out.length < count) out.push({});
  return out;
}

// Writes pad to this instance's dial count without truncating a longer list: presets are shared by decks with different dial counts.
function growDials(dials: readonly DeckDial[], count: number): DeckDial[] {
  return padDials(dials, Math.max(count, dials.length));
}

interface DialContainer { slots: DeckSlot[]; dials?: DeckDial[]; }

/**
 * The dials shown for a page + folder path, padded to `count`. A folder
 * without its own dials keeps showing the nearest enclosing level's.
 */
export function resolveViewDials(
  deck: DeckConfig,
  page: number,
  folderPath: readonly number[],
  count: number,
): DeckDial[] {
  let container: DialContainer = pageAt(deck, page);
  let dials = container.dials;
  for (const idx of folderPath) {
    const folder: DialContainer | undefined = container.slots[idx]?.folder;
    if (!folder) break;
    container = folder;
    dials = folder.dials ?? dials;
  }
  return padDials(dials ?? [], count);
}

/** Whether the dials shown at a folder path come from an enclosing level (the folder has none of its own). */
export function dialsInherited(deck: DeckConfig, page: number, folderPath: readonly number[]): boolean {
  let container: DialContainer = pageAt(deck, page);
  let inherited = false;
  for (const idx of folderPath) {
    const folder: DialContainer | undefined = container.slots[idx]?.folder;
    if (!folder) return true;
    container = folder;
    inherited = !folder.dials;
  }
  return inherited;
}

function stripDialHotkeyTags(dials: readonly DeckDial[]): DeckDial[] {
  const strip = (d: DeckDial): DeckDial => {
    const out = { ...d };
    if (d.action?.type === 'custom' && d.action.hotkeyTags) {
      const action = { ...d.action };
      delete action.hotkeyTags;
      out.action = action;
    }
    if (d.stack) out.stack = d.stack.map(strip);
    return out;
  };
  return dials.map(strip);
}

// A folder without its own dials inherits the enclosing level's, so the first
// write inside it materializes that inherited set as the folder's own.
function mapDialsLevel<T extends DialContainer>(
  container: T,
  folderPath: readonly number[],
  depth: number,
  inherited: readonly DeckDial[] | undefined,
  count: number,
  fn: (dials: DeckDial[]) => DeckDial[],
): T {
  // A folder's first write copies the enclosing level's dials; a copy must not share hotkey tags with the original.
  const own = container.dials ?? (inherited ? stripDialHotkeyTags(inherited) : inherited);
  if (depth === folderPath.length) return { ...container, dials: fn(growDials(own ?? [], count)) };
  const idx = folderPath[depth];
  return {
    ...container,
    slots: container.slots.map((s, i) => (i !== idx || !s.folder
      ? s
      : { ...s, folder: mapDialsLevel(s.folder, folderPath, depth + 1, own, count, fn) })),
  };
}

/** Immutably replace the dial at (page, folderPath, dialIndex). */
export function updateDialAt(
  deck: DeckConfig,
  page: number,
  folderPath: readonly number[],
  dialIndex: number,
  next: DeckDial,
  count: number,
): DeckConfig {
  const p = clampPageIndex(deck, page);
  const pages = deck.pages.slice();
  pages[p] = mapDialsLevel(pageAt(deck, p), folderPath, 0, undefined, Math.max(count, dialIndex + 1),
    dials => dials.map((d, i) => (i === dialIndex ? next : d)));
  return { ...deck, pages };
}

/** Immutably swap two dials at the given page + folder level (drag-reorder). */
export function swapDialsAt(
  deck: DeckConfig,
  page: number,
  folderPath: readonly number[],
  from: number,
  to: number,
  count: number,
): DeckConfig {
  if (from === to) return deck;
  const p = clampPageIndex(deck, page);
  const pages = deck.pages.slice();
  pages[p] = mapDialsLevel(pageAt(deck, p), folderPath, 0, undefined, Math.max(count, from + 1, to + 1), dials => {
    const out = dials.slice();
    [out[from], out[to]] = [out[to], out[from]];
    return out;
  });
  return { ...deck, pages };
}

/** Immutably replace the slot at (page, folderPath, slotIndex). */
export function updateSlotAt(
  deck: DeckConfig,
  page: number,
  folderPath: readonly number[],
  slotIndex: number,
  next: DeckSlot,
  count: DepthCount,
): DeckConfig {
  const p = clampPageIndex(deck, page);
  const pages = deck.pages.slice();
  pages[p] = {
    ...pageAt(deck, p),
    slots: mapLevel(growSlots(pageAt(deck, p).slots, countAt(count, 0)), folderPath, 0, count, slots =>
      slots.map((s, i) => (i === slotIndex ? next : s))),
  };
  return { ...deck, pages };
}

/** Immutably swap two slots at the given page + folder level (drag-reorder). */
export function swapSlots(
  deck: DeckConfig,
  page: number,
  folderPath: readonly number[],
  from: number,
  to: number,
  count: DepthCount,
): DeckConfig {
  if (from === to) return deck;
  const p = clampPageIndex(deck, page);
  const pages = deck.pages.slice();
  pages[p] = {
    ...pageAt(deck, p),
    slots: mapLevel(growSlots(pageAt(deck, p).slots, countAt(count, 0)), folderPath, 0, count, slots => {
      const out = slots.slice();
      [out[from], out[to]] = [out[to], out[from]];
      return out;
    }),
  };
  return { ...deck, pages };
}

function mapLevel(
  slots: DeckSlot[],
  folderPath: readonly number[],
  depth: number,
  count: DepthCount,
  fn: (slots: DeckSlot[]) => DeckSlot[],
): DeckSlot[] {
  if (depth === folderPath.length) return fn(slots);
  const idx = folderPath[depth];
  return slots.map((s, i) => {
    if (i !== idx) return s;
    const child = growSlots(s.folder?.slots ?? [], countAt(count, depth + 1));
    return { ...s, folder: { ...s.folder, slots: mapLevel(child, folderPath, depth + 1, count, fn) } };
  });
}

/** Upper bound on pages per deck; bounds page-strip and folder-nav growth. */
export const MAX_DECK_PAGES = 10;

/** Appends a page, up to MAX_DECK_PAGES (no-op at the cap); with `sharedDials` it gets the deck's shared dials. */
export function addPage(deck: DeckConfig, sharedDials = false): DeckConfig {
  if (deck.pages.length >= MAX_DECK_PAGES) return deck;
  const dials = sharedDials ? deck.pages[0]?.dials : undefined;
  return { ...deck, pages: [...deck.pages, dials ? { slots: [], dials: dials.map(cloneDial) } : { slots: [] }] };
}

function cloneDial(dial: DeckDial): DeckDial {
  return structuredClone(dial);
}

function trimDials(dials: readonly DeckDial[] | undefined): DeckDial[] {
  const out = [...(dials ?? [])];
  while (out.length > 0 && !dialHasContent(out[out.length - 1])) out.pop();
  return out;
}

function sameDials(a: readonly DeckDial[] | undefined, b: readonly DeckDial[] | undefined): boolean {
  return JSON.stringify(trimDials(a)) === JSON.stringify(trimDials(b));
}

/** Same dials on every page: the stored choice, else whether every page's dials already match (a page without dials differs from one with). */
export function dialsShared(deck: DeckConfig): boolean {
  if (deck.dialsPerPage !== undefined) return !deck.dialsPerPage;
  const first = deck.pages[0]?.dials;
  return deck.pages.every(p => sameDials(p.dials, first));
}

/** Whether a page holds its own configured dials, set aside while the deck shares page 1's. */
export function hasKeptDials(deck: DeckConfig): boolean {
  return deck.pages.some(p => countConfiguredDials(p.keptDials) > 0);
}

function withDials(page: DeckPage, dials: readonly DeckDial[] | undefined): DeckPage {
  const next: DeckPage = { ...page };
  if (dials) next.dials = dials.map(cloneDial); else delete next.dials;
  return next;
}

/**
 * Shared: every page takes page 1's dials and a page whose own differ keeps
 * them in keptDials. Per page: a page gets its kept dials back, any other
 * page starts with the shared ones. Every page always stores its dials, so
 * a Nexus without this setting reads the same deck.
 */
export function setDialsShared(deck: DeckConfig, shared: boolean): DeckConfig {
  if (shared) {
    const source = deck.pages[0]?.dials;
    const pages = deck.pages.map((page, i) => {
      const next = withDials(page, source);
      if (i > 0 && page.keptDials === undefined && !sameDials(page.dials, source)) next.keptDials = page.dials ?? [];
      return next;
    });
    return { ...deck, pages, dialsPerPage: false };
  }
  // A copy of page 1's dials must not share its hotkey bindings once the pages edit separately.
  const pages = deck.pages.map((page, i) => {
    const own = page.keptDials ?? (i > 0 && page.dials ? stripDialHotkeyTags(page.dials) : page.dials);
    const next = withDials(page, own);
    delete next.keptDials;
    return next;
  });
  return { ...deck, pages, dialsPerPage: true };
}

/** Copies one page's dials onto every page and records the deck as shared. */
export function syncSharedDials(deck: DeckConfig, fromPage: number): DeckConfig {
  const source = deck.pages[fromPage]?.dials;
  return { ...deck, pages: deck.pages.map(page => withDials(page, source)), dialsPerPage: false };
}

/** Removes the page at `page`. No-op when it's the deck's only page. */
export function removePage(deck: DeckConfig, page: number): DeckConfig {
  if (deck.pages.length <= 1) return deck;
  // A goto aimed past the removed page now points one page earlier; one aimed
  // at it keeps its index (the page that took its place), clamped to the last
  // remaining page.
  const last = deck.pages.length - 2;
  const shift = (t: number) => Math.min(t > page ? t - 1 : t, last);
  return {
    ...deck,
    pages: deck.pages.filter((_, i) => i !== page).map(p => {
      const slots = mapGotoTargets(p.slots, shift);
      return slots === p.slots ? p : { ...p, slots };
    }),
  };
}

function slotHasContent(slot: DeckSlot): boolean {
  if (slot.action || slot.icon || slot.label) return true;
  if (slot.folder) return slot.folder.slots.some(slotHasContent) || !!slot.folder.dials?.some(dialHasContent);
  return false;
}

/** Configured dials in a list, counting each dial once however many stack entries it holds. */
export function countConfiguredDials(dials: readonly DeckDial[] | undefined): number {
  return dials ? dials.filter(dialHasContent).length : 0;
}

/** Bound items (keys plus configured dials) inside a folder, for a delete confirm. */
export function countBoundFolder(folder: { slots: readonly DeckSlot[]; dials?: readonly DeckDial[] }): number {
  return countBoundSlots(folder.slots) + countConfiguredDials(folder.dials);
}

/**
 * Total bound items inside a folder (recursively: keys that act or hold a
 * folder, plus configured dials of nested folders), so a delete-folder confirm
 * can tell the user how much goes with it. slotHasContent above is
 * deliberately wider (a bare icon/label counts) because removing a page also
 * discards styling.
 */
export function countBoundSlots(slots: readonly DeckSlot[]): number {
  let n = 0;
  for (const s of slots) {
    if (s.action || s.folder) n++;
    if (s.folder) n += countBoundSlots(s.folder.slots) + countConfiguredDials(s.folder.dials);
  }
  return n;
}

/** Whether any slot on this page (including nested folders) is configured. */
export function pageHasContent(pageConfig: DeckPage): boolean {
  return pageConfig.slots.some(slotHasContent) || !!pageConfig.dials?.some(dialHasContent);
}

/**
 * Total configured keys (recursively) by the same definition pageHasContent
 * uses (action, folder, icon or label) - for a page-removal confirm, which
 * must count everything pageHasContent triggered on. countBoundSlots is
 * narrower (action/folder only) and undercounts a page holding only
 * icon/label styling, misreporting it as "0 keys" removed.
 */
export function countConfiguredSlots(slots: readonly DeckSlot[]): number {
  let n = 0;
  for (const s of slots) {
    if (slotHasContent(s)) n++;
    if (s.folder) n += countConfiguredSlots(s.folder.slots) + countConfiguredDials(s.folder.dials);
  }
  return n;
}

// Trailing-edge debounce so a burst of edits (typing a label, dragging a key)
// collapses into one auto-save; used by useDeckInstance's preset auto-save
// and its undo-history burst coalescing.
export const AUTO_SAVE_DEBOUNCE_MS = 1000;

export interface FitGridPreset { cols: number; rows: number; deck: DeckConfig; }
/** A deck's "Page keys: Off": `swipe` when a touch strip or touch keys always turn pages, `encoders` bounding which of a page's dials exist on the deck. */
export interface PageKeysOff { swipe: boolean; encoders: number; }
/** `pageNav: false` (a display-less surface such as a pedal) skips the multi-page auto nav keys, so its keys keep their authored meaning; overflow chunking still gets its own nav. `pageKeysOff` skips them only on pages that turnsWithoutPageKeys. */
export interface FitGridTarget { cols: number; rows: number; kind: 'physical' | 'widget'; pageNav?: boolean; pageKeysOff?: PageKeysOff; }

/** The deck's "Page keys: Off" for the fit, or undefined when the auto keys stay (Automatic, no key images, or no swipe and no dial). Mirrors StreamDeckModel.PageKeysOffFor. */
export function pageKeysOffFor(deck: { format: string; encoders?: number; touchKeys?: number; screen?: { kind: string } | null; pageKeys?: string }): PageKeysOff | undefined {
  const encoders = deck.encoders ?? 0;
  const swipe = (deck.touchKeys ?? 0) > 0 || (deck.screen?.kind === 'touchStrip' && encoders > 0);
  return deck.pageKeys === 'off' && deck.format !== '' && (swipe || encoders > 0) ? { swipe, encoders } : undefined;
}

/** The deck swipes, or this page has a Page dial the deck has, alone or in a stack (every dial deck can cycle a stack to it). Mirrors DeckConfigNavigation.TurnsWithoutPageKeys. */
export function turnsWithoutPageKeys(page: DeckPage, off: PageKeysOff): boolean {
  return off.swipe || (page.dials ?? []).slice(0, off.encoders).some(hasPageDial);
}

function hasPageDial(d: DeckDial | undefined): boolean {
  if (!d) return false;
  return d.stack && d.stack.length >= 2 ? d.stack.some(e => e?.action?.type === 'page') : d.action?.type === 'page';
}

/** Goto dropdown entries, one per AUTHORED page: the value is the page's first fitted chunk and the number is that chunk's number in the page strip. */
export function gotoPageOptions(pageStarts: readonly number[]): { value: string; n: number }[] {
  return pageStarts.map(start => ({ value: String(start), n: start + 1 }));
}

/** Editable slot capacity of a folder at `depth` (0 = a page's root level), matching slotCountAtDepth's physical-Back-key reservation. */
function fitFolderCapacity(kind: FitGridTarget['kind'], keyCount: number, depth: number): number {
  if (kind === 'widget' || depth === 0) return keyCount;
  return Math.max(0, keyCount - 1);
}

// Folders don't paginate (DeckFolder has no page axis of its own); overflow
// content beyond a folder's capacity is dropped, same as any other resize.
function fitSlot(slot: DeckSlot, kind: FitGridTarget['kind'], keyCount: number, depth: number): DeckSlot {
  if (!slot.folder) return slot;
  const capacity = fitFolderCapacity(kind, keyCount, depth);
  const slots = padSlots(slot.folder.slots, capacity).map(s => fitSlot(s, kind, keyCount, depth + 1));
  return { ...slot, folder: { ...slot.folder, slots } };
}

function trimmedLength(slots: readonly DeckSlot[]): number {
  let n = slots.length;
  while (n > 0 && !slotHasContent(slots[n - 1])) n--;
  return n;
}

const autoNextSlot = (): DeckSlot => ({ action: { type: 'page', op: 'next' }, auto: true });
const autoPrevSlot = (): DeckSlot => ({ action: { type: 'page', op: 'prev' }, auto: true });

/**
 * Where one fitted root-level slot's content actually lives: a synthesized
 * next/prev nav key (never persisted, never editable), or a specific slot of
 * a specific AUTHORED page. The editor writes through this to keep editing
 * the pre-fit preset even while rendering the fitted projection; nested
 * folder indices need no translation (fitSlot pads/truncates a folder's own
 * slots without reordering them).
 */
export type FittedSlotOrigin = { kind: 'auto' } | { kind: 'authored'; page: number; slotIndex: number };

const AUTO_ORIGIN: FittedSlotOrigin = { kind: 'auto' };

interface FittedPageResult { page: DeckPage; origins: FittedSlotOrigin[]; }

/** Root slot indices (within the first `limit` slots) holding a page key for `op`. */
function ownPageKeyIndices(slots: readonly DeckSlot[], op: 'next' | 'prev', limit: number): Set<number> {
  const found = new Set<number>();
  for (let i = 0; i < limit; i++) {
    const a = slots[i].action;
    if (a?.type === 'page' && a.op === op) found.add(i);
  }
  return found;
}

const chunkHasAuthored = (r: FittedPageResult, indices: ReadonlySet<number>) =>
  r.origins.some(o => o.kind === 'authored' && indices.has(o.slotIndex));

/**
 * Fits one authored page's slots to a target key count T, chunking into
 * multiple pages with synthesized next/prev nav keys when the authored
 * content overflows T. `hasPrevNeighbour` / `hasNextNeighbour` say the page
 * has an authored page before / after it: its first chunk then reserves a
 * prev key and its last chunk a next key even when nothing overflows, so
 * every page is reachable by tap. A page's own page key suppresses the
 * matching auto key only when it sits in the chunk that would carry it (own
 * prev in the first chunk, own next in the last); otherwise the neighbour
 * would be unreachable. Requires T >= 3 (room for prev + 1 content + next in
 * a middle chunk); a smaller T truncates instead of chunking.
 */
function fitPageWithOrigins(
  slots: readonly DeckSlot[],
  authoredPage: number,
  kind: FitGridTarget['kind'],
  keyCount: number,
  hasPrevNeighbour: boolean,
  hasNextNeighbour: boolean,
): FittedPageResult[] {
  const trimLen = trimmedLength(slots);
  const content = slots.slice(0, trimLen).map(s => fitSlot(s, kind, keyCount, 1));
  const authoredAt = (i: number): FittedSlotOrigin => ({ kind: 'authored', page: authoredPage, slotIndex: i });

  if (keyCount < 3 || (trimLen <= keyCount && !hasPrevNeighbour && !hasNextNeighbour)) {
    return [{
      page: { slots: padSlots(content, keyCount) },
      origins: Array.from({ length: keyCount }, (_, i) => authoredAt(i)),
    }];
  }

  const chunkPage = (navPrev: boolean, navNext: boolean): FittedPageResult[] => {
    const results: FittedPageResult[] = [];
    let idx = 0;
    while (results.length === 0 || idx < trimLen) {
      const prev = results.length > 0 || navPrev;
      const remaining = trimLen - idx;
      const isLast = remaining <= keyCount - (prev ? 1 : 0) - (navNext ? 1 : 0);
      const take = isLast ? remaining : keyCount - (prev ? 1 : 0) - 1;
      const cells: DeckSlot[] = prev ? [autoPrevSlot()] : [];
      const origins: FittedSlotOrigin[] = prev ? [AUTO_ORIGIN] : [];
      for (let k = 0; k < take; k++) {
        cells.push(content[idx + k]);
        origins.push(authoredAt(idx + k));
      }
      idx += take;
      if (isLast) {
        // Blank cells past the last real key still belong to this authored
        // page (room to add a new key there), never 'auto'.
        const room = keyCount - (navNext ? 1 : 0);
        let pad = 0;
        while (cells.length < room) {
          cells.push({});
          origins.push(authoredAt(trimLen + pad++));
        }
        if (navNext) {
          cells.push(autoNextSlot());
          origins.push(AUTO_ORIGIN);
        }
      } else {
        cells.push(autoNextSlot());
        origins.push(AUTO_ORIGIN);
      }
      results.push({ page: { slots: cells }, origins });
      if (isLast) break;
    }
    return results;
  };

  const ownPrev = ownPageKeyIndices(slots, 'prev', trimLen);
  const ownNext = ownPageKeyIndices(slots, 'next', trimLen);
  let navPrev = hasPrevNeighbour && ownPrev.size === 0;
  let navNext = hasNextNeighbour && ownNext.size === 0;
  // Flags only ever turn on, so this settles in at most two extra passes.
  for (;;) {
    const results = chunkPage(navPrev, navNext);
    const firstOk = !hasPrevNeighbour || navPrev || chunkHasAuthored(results[0], ownPrev);
    const lastOk = !hasNextNeighbour || navNext || chunkHasAuthored(results[results.length - 1], ownNext);
    if (firstOk && lastOk) return results;
    if (!firstOk) navPrev = true;
    if (!lastOk) navNext = true;
  }
}

/**
 * Chunks `preset`'s authored config to fit `target`'s key count, inserting
 * auto next/prev nav keys on overflow (DeckConfigNavigation.FitToGrid's web
 * counterpart; both sides load fitToGrid.vectors.json).
 */
export function fitToGrid(preset: FitGridPreset, target: FitGridTarget): DeckConfig {
  return fitToGridWithOrigins(preset, target).config;
}

/** Rewrites the target of every `goto` page key in `slots`, folders included. Returns the same array when nothing changes; never mutates. */
export function mapGotoTargets(slots: DeckSlot[], fn: (target: number) => number): DeckSlot[] {
  let changed = false;
  const next = slots.map(slot => {
    let out = slot;
    const a = slot.action;
    if (a?.type === 'page' && a.op === 'goto' && a.target !== undefined) {
      const target = fn(a.target);
      if (target !== a.target) out = { ...out, action: { ...a, target } };
    }
    if (slot.folder) {
      const inner = mapGotoTargets(slot.folder.slots, fn);
      if (inner !== slot.folder.slots) out = { ...out, folder: { ...slot.folder, slots: inner } };
    }
    if (out !== slot) changed = true;
    return out;
  });
  return changed ? next : slots;
}

export interface FitToGridResult {
  config: DeckConfig;
  /** Per AUTHORED page: the fitted index of its first chunk (what a `goto` to it must show). */
  pageStarts: number[];
  /** Per fitted page, per root-level slot index: where that key's content actually lives. */
  origins: FittedSlotOrigin[][];
  /** Per fitted page: which authored page it was chunked from. */
  pageOrigins: number[];
}

/**
 * Same projection as fitToGrid, plus the fitted -> authored slot map an
 * editing surface needs to write through the fitted view it shows the user
 * back onto the real preset (see deckTarget.ts's makePresetDeckTarget).
 */
export function fitToGridWithOrigins(preset: FitGridPreset, target: FitGridTarget): FitToGridResult {
  const keyCount = target.cols * target.rows;
  const lastPage = preset.deck.pages.length - 1;
  // Every page of a multi-page deck reaches its neighbours by tap: prev on
  // all but the first page, next on all but the last. A page's own page key
  // suppresses the matching auto key only in the chunk that would carry it
  // (see fitPageWithOrigins). Fit-time only; the stored preset never holds
  // these keys. Nav does not wrap (the first page has no prev, the last no
  // next), same as overflow chunks. A target without pageNav skips this.
  const pageNav = target.pageNav !== false;
  const off = target.pageKeysOff;
  const perAuthoredPage = preset.deck.pages.map((p, authoredPage) => {
    const nav = pageNav && !(off && turnsWithoutPageKeys(p, off));
    return fitPageWithOrigins(p.slots, authoredPage, target.kind, keyCount, nav && authoredPage > 0, nav && authoredPage < lastPage)
      .map(r => (p.dials ? { ...r, page: { ...r.page, dials: p.dials } } : r));
  });
  const flat = perAuthoredPage.flat();
  if (flat.length === 0) {
    return {
      pageStarts: [0],
      config: { pages: [{ slots: padSlots([], keyCount) }], defaultTitleStyle: preset.deck.defaultTitleStyle },
      origins: [Array.from({ length: keyCount }, () => AUTO_ORIGIN)],
      pageOrigins: [0],
    };
  }
  const pageStarts: number[] = [];
  perAuthoredPage.reduce((n, results) => { pageStarts.push(n); return n + results.length; }, 0);
  // A goto target is an AUTHORED page index; once earlier pages split into
  // chunks the displayed index of that page moves, so retarget it onto the
  // page's first chunk. Fitted copy only; the stored preset keeps authored indices.
  const retarget = (t: number) => pageStarts[t] ?? t;
  const pages = flat.map(r => {
    const slots = mapGotoTargets(r.page.slots, retarget);
    return slots === r.page.slots ? r.page : { ...r.page, slots };
  });
  return {
    pageStarts,
    config: { pages, defaultTitleStyle: preset.deck.defaultTitleStyle },
    origins: flat.map(r => r.origins),
    pageOrigins: perAuthoredPage.flatMap((results, authoredPage) => results.map(() => authoredPage)),
  };
}

/** How many fitted pages `preset` spans on `target`. */
export function fitPageCount(preset: FitGridPreset, target: FitGridTarget): number {
  return fitToGrid(preset, target).pages.length;
}

/** Where an authored key shows on `target`'s fitted pages: the fitted page and root slot index, or null. */
export function authoredToFitted(
  preset: FitGridPreset,
  target: FitGridTarget,
  authoredPage: number,
  authoredIndex: number,
): { page: number; index: number } | null {
  const { origins } = fitToGridWithOrigins(preset, target);
  for (let page = 0; page < origins.length; page++) {
    const index = origins[page].findIndex(o => o.kind === 'authored' && o.page === authoredPage && o.slotIndex === authoredIndex);
    if (index >= 0) return { page, index };
  }
  return null;
}

/** The first fitted page an authored page starts on, or null. */
export function authoredPageToFitted(preset: FitGridPreset, target: FitGridTarget, authoredPage: number): number | null {
  const at = fitToGridWithOrigins(preset, target).pageOrigins.indexOf(authoredPage);
  return at < 0 ? null : at;
}
