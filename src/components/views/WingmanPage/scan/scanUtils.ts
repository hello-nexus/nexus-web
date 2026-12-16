import type { CleanupAction, ScanCategory, ScanChange, ScanFindings, ScanItem } from '../../../../api/wingmanScan';

export const SCAN_FILTERS = ['cleanup', 'attention', 'all', 'new', 'gone', 'marked'] as const;
export type ScanFilter = (typeof SCAN_FILTERS)[number];

export type FlagReason = 'bloat' | 'suspicious' | 'orphan' | 'missingFile' | 'unsignedSystem';

/** Why an item is flagged, in the order the row names them; empty when it is not flagged. */
export function flagReasons(item: ScanItem): FlagReason[] {
  if (!item.flagged) return [];
  const out: FlagReason[] = [];
  const category = item.ai?.category;
  if (category === 'bloat') out.push('bloat');
  if (category === 'suspicious') out.push('suspicious');
  if (item.orphan) out.push('orphan');
  if (item.missingFile) out.push('missingFile');
  if (!item.signed && item.runsAsSystem) out.push('unsignedSystem');
  return out;
}

export interface ScanCounts {
  /** Items with an explanation, from the AI or classed locally as Nexus's own or the user's. */
  explained: number;
  flagged: number;
  fresh: number;
  gone: number;
  marked: number;
}

export function scanCounts(findings: ScanFindings): ScanCounts {
  const c: ScanCounts = { explained: 0, flagged: 0, fresh: 0, gone: 0, marked: 0 };
  for (const i of findings.items) {
    if (i.status === 'gone') { c.gone += 1; continue; }
    if (i.ai || i.localClass) c.explained += 1;
    if (i.flagged) c.flagged += 1;
    if (i.isNew) c.fresh += 1;
    if (i.mark) c.marked += 1;
  }
  return c;
}

export type RowVerdict = 'gone' | 'suspicious' | 'notNeeded' | 'lookAt' | 'new';

/** The one plain-language badge a row carries; a kept item has none, since its Kept badge says it. */
export function rowVerdict(item: ScanItem): RowVerdict | null {
  if (item.status === 'gone') return 'gone';
  if (item.mark) return null;
  if (item.ai?.category === 'suspicious') return 'suspicious';
  if (item.recommended != null || item.ai?.category === 'bloat') return 'notNeeded';
  if (item.flagged) return 'lookAt';
  return item.isNew ? 'new' : null;
}

const FILTER_ORDER: readonly ScanFilter[] = SCAN_FILTERS;

/** The chips worth showing: Clean up while there is something to clean or a job to show, All always, the rest only with something behind them. */
export function visibleFilters(counts: Readonly<Record<ScanFilter, number>>, cleanupShown: boolean): ScanFilter[] {
  return FILTER_ORDER.filter(f => (f === 'cleanup' ? cleanupShown : f === 'all' || counts[f] > 0));
}

/** The chip to show active: the picked one while it is still visible, else Worth a look, else All. */
export function resolveFilter(picked: ScanFilter, visible: readonly ScanFilter[]): ScanFilter {
  if (visible.includes(picked)) return picked;
  return visible.includes('attention') ? 'attention' : 'all';
}

export function filterItems(items: readonly ScanItem[], filter: ScanFilter): ScanItem[] {
  const present = (i: ScanItem) => i.status === 'present';
  switch (filter) {
    case 'cleanup': return recommendedItems(items);
    case 'attention': return items.filter(i => present(i) && i.flagged);
    case 'all': return items.filter(present);
    case 'new': return items.filter(i => i.status === 'present' && i.isNew);
    case 'gone': return items.filter(i => i.status === 'gone');
    case 'marked': return items.filter(i => i.mark !== undefined);
  }
}

/** Flagged first, then the heaviest in memory, then by name. */
export function sortItems(items: readonly ScanItem[]): ScanItem[] {
  return [...items].sort((a, b) =>
    Number(b.flagged) - Number(a.flagged)
    || (b.memMb || 0) - (a.memMb || 0)
    || a.name.localeCompare(b.name));
}

/** Newest first. */
export function changesFor(changes: readonly ScanChange[], key?: string): ScanChange[] {
  return changes.filter(c => key === undefined || c.key === key).sort((a, b) => b.tUtcMs - a.tUtcMs);
}

/** The items this user cleaned up: uninstalled, or still switched off at startup after a disable. */
export function cleanedUpItems(findings: ScanFindings): ScanItem[] {
  const latest = new Map<string, ScanChange>();
  const uninstalled = new Set<string>();
  for (const c of findings.changes) {
    if (c.type === 'uninstalled') uninstalled.add(c.key);
    if (c.type === 'startup-disabled' || c.type === 'startup-enabled') {
      const seen = latest.get(c.key);
      if (!seen || c.tUtcMs >= seen.tUtcMs) latest.set(c.key, c);
    }
  }
  return findings.items.filter(i => uninstalled.has(i.key) || (i.status === 'present' && !i.startupEnabled && latest.get(i.key)?.type === 'startup-disabled'));
}

export interface ScanHomeFacts {
  /** Every item the scan covered that is still on the PC. */
  scanned: number;
  /** What the recommended clean-up could give back, from today's numbers; null when nothing is recommended. */
  reclaimable: (CleanupTotals & { count: number }) | null;
  explained: number;
  flagged: number;
  cleaned: number;
  /** Totals the service measured across its clean-ups; null for a part it never measured. */
  reclaimedMemMb: number | null;
  reclaimedDiskMb: number | null;
  firstScanPending: boolean;
}

export function scanHomeFacts(findings: ScanFindings): ScanHomeFacts {
  const counts = scanCounts(findings);
  const cleaned = cleanedUpItems(findings);
  const r = findings.reclaimed;
  return {
    scanned: findings.items.filter(i => i.status === 'present').length,
    reclaimable: reclaimableTotals(findings.items),
    explained: counts.explained,
    flagged: counts.flagged,
    cleaned: cleaned.length,
    reclaimedMemMb: positive(r.memMb) > 0 ? r.memMb : null,
    reclaimedDiskMb: positive(r.diskMb) > 0 ? r.diskMb : null,
    firstScanPending: firstScanPending(findings),
  };
}

export type ScanPanelState = 'ready' | 'unsupported' | 'firstRun';

export function scanPanelState(findings: ScanFindings): ScanPanelState {
  if (!findings.supported) return 'unsupported';
  return findings.lastScanUtcMs > 0 ? 'ready' : 'firstRun';
}

export function canToggleStartup(item: ScanItem): boolean {
  return item.status === 'present' && item.canDisableStartup && !item.neededByGames && item.localClass !== 'nexus';
}

export function canUninstall(item: ScanItem): boolean {
  return item.status === 'present' && item.canUninstall && !item.neededByGames && item.localClass !== 'nexus';
}

const sizeFormat = (locale: string, unit: 'megabyte' | 'gigabyte' | 'terabyte', digits: number) =>
  new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: digits });

/** Memory in MB, or GB with one decimal from a gigabyte up; the unit text comes from the locale. */
export function formatMemory(mb: number, locale: string): string {
  return mb >= 1024 ? sizeFormat(locale, 'gigabyte', 1).format(mb / 1024) : sizeFormat(locale, 'megabyte', 0).format(mb);
}

/** Disk in MB below a gigabyte, GB with one decimal up to a terabyte, TB beyond. */
export function formatDisk(mb: number, locale: string): string {
  if (mb >= 1024 * 1024) return sizeFormat(locale, 'terabyte', 1).format(mb / (1024 * 1024));
  return mb >= 1024 ? sizeFormat(locale, 'gigabyte', 1).format(mb / 1024) : sizeFormat(locale, 'megabyte', 0).format(mb);
}

/** The service keeps a record of what the user has seen: any item carries a boolean `unseen`. An older service sends none. */
export const seenTracked = (findings: ScanFindings): boolean => findings.items.some(i => typeof i.unseen === 'boolean');

/**
 * Flagged items still on the PC that the user has not looked at: what the sidebar badge counts and what Home lists.
 * The service's `unseen` already means present, flagged, not kept, new and never shown; an older service sends none,
 * so flagged and `isNew` stand in.
 */
export function unseenFlaggedItems(findings: ScanFindings): ScanItem[] {
  if (!findings.supported) return [];
  const tracked = seenTracked(findings);
  return findings.items.filter(i => i.status === 'present' && (tracked ? i.unseen === true : i.flagged && i.isNew && !i.mark));
}

export const unreviewedFlaggedCount = (findings: ScanFindings): number => unseenFlaggedItems(findings).length;

const ACTION_ORDER: readonly CleanupAction[] = ['uninstall', 'remove-store-app', 'disable-startup', 'stop'];

/** What a clean-up may do to an item. Nothing for an item a game needs; the service's own flags win over the web's reading of `kinds`. */
export function availableActions(item: ScanItem): CleanupAction[] {
  if (item.status !== 'present' || item.neededByGames || item.localClass === 'nexus') return [];
  const can: Record<CleanupAction, boolean> = {
    uninstall: item.canUninstall,
    'remove-store-app': item.canRemoveStoreApp,
    'disable-startup': item.canDisableStartup,
    stop: item.canStop,
  };
  return ACTION_ORDER.filter(a => can[a]);
}

/** The service's recommendation when this item can take it, else the most thorough action it allows. */
export function defaultAction(item: ScanItem): CleanupAction | null {
  const actions = availableActions(item);
  const wanted = item.recommended?.action;
  if (wanted && actions.includes(wanted)) return wanted;
  return actions[0] ?? null;
}

const CLEANUP_CATEGORIES: readonly ScanCategory[] = ['bloat', 'suspicious', 'optional'];
const CATEGORY_ORDER: readonly ScanCategory[] = ['bloat', 'suspicious', 'optional', 'unknown', 'useful', 'game-launcher', 'driver-hardware', 'essential'];

/** Items worth offering for a clean-up: something can be done to them, nothing protects them, and they are flagged, recommended or of a removable kind. */
export function cleanupCandidates(items: readonly ScanItem[]): ScanItem[] {
  return items.filter(i => !i.mark && availableActions(i).length > 0
    && (i.recommended != null || i.flagged || (i.ai !== undefined && CLEANUP_CATEGORIES.includes(i.ai.category))));
}

/** Only an item the service recommends starts ticked. */
export const isPreselected = (item: ScanItem): boolean => item.recommended != null && defaultAction(item) !== null;

export interface CleanupGroup { category: ScanCategory; items: ScanItem[] }

/** Bloat first, then suspicious, optional and the rest; heaviest memory first inside a group. */
export function groupCandidates(items: readonly ScanItem[]): CleanupGroup[] {
  const groups = new Map<ScanCategory, ScanItem[]>();
  for (const item of items) {
    const category = item.ai?.category ?? 'unknown';
    groups.set(category, [...(groups.get(category) ?? []), item]);
  }
  return CATEGORY_ORDER.filter(c => groups.has(c)).map(category => ({
    category,
    items: [...groups.get(category)!].sort((a, b) => (b.memMb || 0) - (a.memMb || 0) || a.name.localeCompare(b.name)),
  }));
}

export interface CleanupTotals { memMb: number; diskMb: number; diskKnown: boolean; startupItems: number }

const positive = (n: number | null | undefined): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0);

/** What the chosen actions could give back, from today's numbers: an estimate, never a measurement. */
export function cleanupTotals(picks: readonly { item: ScanItem; action: CleanupAction }[]): CleanupTotals {
  const t: CleanupTotals = { memMb: 0, diskMb: 0, diskKnown: false, startupItems: 0 };
  for (const { item, action } of picks) {
    t.memMb += positive(item.memMb);
    if ((action === 'uninstall' || action === 'remove-store-app') && positive(item.diskMb) > 0) { t.diskMb += positive(item.diskMb); t.diskKnown = true; }
    if (item.startupEnabled && action !== 'stop') t.startupItems += 1;
  }
  return t;
}

/** The first-scan report shows once: the scan finished and the user has not reviewed it. */
const KNOWN_CODES: readonly string[] = [
  'restore-point-failed', 'refused-protected', 'not-found', 'uninstaller-running', 'uninstaller-refused', 'uninstaller-not-finished',
  'nothing-stopped', 'startup-partial', 'store-package-invalid', 'store-remove-failed', 'already-queued', 'cleanup-running',
  'scan-running', 'unsupported', 'invalid-request', 'unexpected', 'store-unavailable',
];

/** The localized line for a service result code; a code the web does not know gets the generic line, never the service's English. */
export function codeLine(code: string | undefined, t: (key: string) => string): string {
  return t(`wingman.scan.code.${code && KNOWN_CODES.includes(code) ? code : 'generic'}`);
}

export const firstScanPending = (findings: ScanFindings): boolean => findings.firstScan.completedUtcMs > 0 && !findings.firstScan.reviewed;

/** Items the service recommends cleaning up and that can take its action: what the Clean up view offers. */
export function recommendedItems(items: readonly ScanItem[]): ScanItem[] {
  return cleanupCandidates(items).filter(isPreselected);
}

/** The estimate for the recommended items, each with its default action; null when there are none. */
export function reclaimableTotals(items: readonly ScanItem[]): (CleanupTotals & { count: number }) | null {
  const picks = recommendedItems(items).map(item => ({ item, action: defaultAction(item)! }));
  return picks.length === 0 ? null : { ...cleanupTotals(picks), count: picks.length };
}

/** The chip a first visit lands on: Clean up on an unreviewed first scan with something recommended, else what needs attention, else everything. */
export function defaultScanFilter(findings: ScanFindings): ScanFilter {
  if (firstScanPending(findings) && recommendedItems(findings.items).length > 0) return 'cleanup';
  return scanCounts(findings).flagged > 0 ? 'attention' : 'all';
}

export const REMOVE_ACTIONS: readonly CleanupAction[] = ['uninstall', 'remove-store-app'];

export type UndoKind = 'restore' | 'startup';

/** What lets the user take these actions back: a restore point when anything is removed, the startup switch when that is all there is. */
export function undoKind(actions: readonly CleanupAction[]): UndoKind | null {
  if (actions.length === 0) return null;
  if (actions.some(a => REMOVE_ACTIONS.includes(a))) return 'restore';
  return actions.every(a => a === 'disable-startup') ? 'startup' : null;
}

/** What starts with the PC today, Nexus's own entries left out. */
export const startupItems = (items: readonly ScanItem[]): ScanItem[] =>
  items.filter(i => i.status === 'present' && i.startupEnabled && i.localClass !== 'nexus');

/** The recommended items biggest in memory first, then by name: the ones Home puts forward. */
export function topRecommended(items: readonly ScanItem[], limit: number): ScanItem[] {
  return [...recommendedItems(items)]
    .sort((a, b) => (b.memMb || 0) - (a.memMb || 0) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export interface GiveBack { memMb: number; diskMb: number; startup: boolean }

/** What one item gives back with an action, from its own fields only. */
export function giveBack(item: ScanItem, action: CleanupAction): GiveBack {
  const t = cleanupTotals([{ item, action }]);
  return { memMb: t.memMb, diskMb: t.diskKnown ? t.diskMb : 0, startup: t.startupItems > 0 };
}

/** Whether the scan actually weighed the apps: the service recommends only apps it could explain, so an empty list proves nothing until they were. */
export type Judgement = 'judged' | 'locked' | 'looking';

/** The share of weighable apps left unjudged (pending or not covered by Wingman Pro) above which no verdict is given. */
const UNJUDGED_SHARE = 0.25;

const isLockedOut = (i: ScanItem) => i.explainState === 'unavailable' && i.explainReason === 'not-entitled';
const weighable = (items: readonly ScanItem[]) => items.filter(i => i.status === 'present' && i.explainState !== 'local');

/** How many apps the scan has not judged yet: still queued, or beyond what Wingman Pro covers. */
export const unjudgedCount = (items: readonly ScanItem[]): number => weighable(items).filter(i => i.explainState === 'pending' || isLockedOut(i)).length;

export function judgement(items: readonly ScanItem[]): Judgement {
  if (recommendedItems(items).length > 0) return 'judged';
  const all = weighable(items);
  if (all.length === 0) return 'judged';
  const locked = all.filter(isLockedOut).length;
  const pending = all.filter(i => i.explainState === 'pending').length;
  if ((locked + pending) / all.length < UNJUDGED_SHARE) return 'judged';
  return locked > pending ? 'locked' : 'looking';
}

/** Some recommended item gives back memory or stops starting with the PC, so "slowing your PC down" is true of it. */
export const hasSpeedImpact = (items: readonly ScanItem[]): boolean =>
  recommendedItems(items).some(i => {
    const give = giveBack(i, defaultAction(i)!);
    return give.memMb > 0 || give.startup;
  });
