import type { CleanupAction, ScanCategory, ScanChange, ScanFindings, ScanItem } from '../../../../api/wingmanScan';

export const SCAN_FILTERS = ['attention', 'all', 'bloat', 'suspicious', 'new', 'gone', 'marked'] as const;
export type ScanFilter = (typeof SCAN_FILTERS)[number];

const DAY_MS = 86_400_000;
// An item first seen this long after the earliest one arrived with a later scan; the first scan finds everything at once.
const FIRST_SCAN_SPREAD_MS = 3_600_000;
const NEW_WINDOW_DAYS = 7;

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

function baselineMs(items: readonly ScanItem[]): number {
  let min = Infinity;
  for (const i of items) if (i.firstSeenUtcMs > 0 && i.firstSeenUtcMs < min) min = i.firstSeenUtcMs;
  return min;
}

/** Present items that showed up after the first scan, within the last week. */
export function isNewItem(item: ScanItem, baseline: number, nowMs: number): boolean {
  return item.status === 'present'
    && item.firstSeenUtcMs - baseline > FIRST_SCAN_SPREAD_MS
    && nowMs - item.firstSeenUtcMs <= NEW_WINDOW_DAYS * DAY_MS;
}

export interface ScanCounts {
  /** Items with an explanation, from the AI or classed locally as Nexus's own or the user's. */
  explained: number;
  flagged: number;
  fresh: number;
  gone: number;
  marked: number;
}

export function scanCounts(findings: ScanFindings, nowMs: number): ScanCounts {
  const base = baselineMs(findings.items);
  const c: ScanCounts = { explained: 0, flagged: 0, fresh: 0, gone: 0, marked: 0 };
  for (const i of findings.items) {
    if (i.status === 'gone') { c.gone += 1; continue; }
    if (i.ai || i.localClass) c.explained += 1;
    if (i.flagged) c.flagged += 1;
    if (isNewItem(i, base, nowMs)) c.fresh += 1;
    if (i.mark) c.marked += 1;
  }
  return c;
}

export function filterItems(items: readonly ScanItem[], filter: ScanFilter, nowMs: number): ScanItem[] {
  const base = baselineMs(items);
  const present = (i: ScanItem) => i.status === 'present';
  switch (filter) {
    case 'attention': return items.filter(i => present(i) && i.flagged);
    case 'all': return items.filter(present);
    case 'bloat': return items.filter(i => present(i) && i.ai?.category === 'bloat');
    case 'suspicious': return items.filter(i => present(i) && i.ai?.category === 'suspicious');
    case 'new': return items.filter(i => isNewItem(i, base, nowMs));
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
  explained: number;
  flagged: number;
  cleaned: number;
  /** MB the cleaned-up items held when last measured; null when none was measured. */
  freedMb: number | null;
  /** Totals the service measured across its clean-ups; null for a part it never measured. */
  reclaimedMemMb: number | null;
  reclaimedDiskMb: number | null;
  firstScanPending: boolean;
}

export function scanHomeFacts(findings: ScanFindings, nowMs: number): ScanHomeFacts {
  const counts = scanCounts(findings, nowMs);
  const cleaned = cleanedUpItems(findings);
  const measured = cleaned.reduce((sum, i) => sum + (Number.isFinite(i.memMb) && i.memMb > 0 ? i.memMb : 0), 0);
  const r = findings.reclaimed;
  return {
    explained: counts.explained,
    flagged: counts.flagged,
    cleaned: cleaned.length,
    freedMb: measured > 0 ? measured : null,
    reclaimedMemMb: r && positive(r.memMb) > 0 ? r.memMb : null,
    reclaimedDiskMb: r && positive(r.diskMb) > 0 ? r.diskMb : null,
    firstScanPending: firstScanPending(findings),
  };
}

export type ScanPanelState = 'ready' | 'unsupported' | 'firstRun';

export function scanPanelState(findings: ScanFindings): ScanPanelState {
  if (!findings.supported) return 'unsupported';
  return findings.lastScanUtcMs > 0 ? 'ready' : 'firstRun';
}

/** An item whose startup entries can be switched: a startup entry, scheduled task or service, still present. */
export function canToggleStartup(item: ScanItem): boolean {
  if (item.canDisableStartup !== undefined) return item.status === 'present' && item.canDisableStartup && !item.neededByGames;
  return item.status === 'present' && item.localClass !== 'nexus' && item.kinds.some(k => k === 'startup' || k === 'task' || k === 'service');
}

export function canUninstall(item: ScanItem): boolean {
  if (item.neededByGames) return false;
  if (item.canUninstall !== undefined) return item.status === 'present' && item.canUninstall;
  return item.status === 'present' && item.localClass !== 'nexus' && item.kinds.includes('app');
}

/** MB as a short size: whole MB under a gigabyte, one decimal in GB beyond. */
export function formatMemory(mb: number, locale: string): string {
  const gb = mb >= 1024;
  const value = gb ? mb / 1024 : mb;
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: gb ? 1 : 0 }).format(value);
  return `${text} ${gb ? 'GB' : 'MB'}`;
}

/** Flagged items that appeared since the first scan and are still present: what the sidebar badge counts. */
export function unreviewedFlaggedCount(findings: ScanFindings, nowMs: number): number {
  if (!findings.supported) return 0;
  const base = baselineMs(findings.items);
  return findings.items.filter(i => i.flagged && isNewItem(i, base, nowMs)).length;
}

const ACTION_ORDER: readonly CleanupAction[] = ['uninstall', 'remove-store-app', 'disable-startup', 'stop'];

/** What a clean-up may do to an item. Nothing for an item a game needs; the service's own flags win over the web's reading of `kinds`. */
export function availableActions(item: ScanItem): CleanupAction[] {
  if (item.status !== 'present' || item.neededByGames || item.localClass === 'nexus') return [];
  const can: Record<CleanupAction, boolean> = {
    uninstall: item.canUninstall ?? item.kinds.includes('app'),
    'remove-store-app': item.canRemoveStoreApp ?? item.kinds.includes('store-app'),
    'disable-startup': item.canDisableStartup ?? item.kinds.some(k => k === 'startup' || k === 'task' || k === 'service'),
    stop: item.canStop ?? false,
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
export const firstScanPending = (findings: ScanFindings): boolean => findings.firstScan != null && !findings.firstScan.reviewed;
