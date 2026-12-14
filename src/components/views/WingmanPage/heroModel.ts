import type { ScanFindings } from '../../../api/wingmanScan';
import { defaultAction, reclaimableTotals, recommendedItems, undoKind, type UndoKind } from './scan/scanUtils';

export type HeroKind = 'checking' | 'never' | 'attention' | 'watch' | 'clear' | 'ready';
export type HeroTone = 'good' | 'warn' | 'info';

export interface GiveStat { id: 'mem' | 'disk' | 'startup'; value: number }

export interface HeroModel {
  kind: HeroKind;
  tone: HeroTone;
  /** Items to clean up for attention, things worth a look for watch, apps checked for clear. */
  count: number;
  progress: number | null;
  gives: GiveStat[];
  undo: UndoKind | null;
  /** When the scan last finished; null when it has not or the scan is not available here. */
  checkedMs: number | null;
}

export interface HeroInput {
  /** Null while loading, unavailable or failed. */
  findings: ScanFindings | null;
  loading: boolean;
  running: boolean;
  progress: number | null;
  /** Checkup rows outside the scan that are worth a look. */
  watchCount: number;
  /** Some checkup row reads good, so "in good shape" rests on something. */
  hasGood: boolean;
}

const base = (kind: HeroKind, tone: HeroTone, over: Partial<HeroModel> = {}): HeroModel =>
  ({ kind, tone, count: 0, progress: null, gives: [], undo: null, checkedMs: null, ...over });

/** The one verdict Home and Scan lead with, from what the scan found and what else the PC reports. */
export function buildHero(input: HeroInput): HeroModel {
  const { findings } = input;
  const scanned = findings !== null && findings.supported;
  const checkedMs = scanned && findings.lastScanUtcMs > 0 ? findings.lastScanUtcMs : null;
  if (input.running || (input.loading && findings === null)) return base('checking', 'info', { progress: input.progress, checkedMs });
  if (scanned && checkedMs === null) return base('never', 'info');
  if (scanned && checkedMs !== null) {
    const recommended = recommendedItems(findings.items);
    if (recommended.length > 0) {
      const totals = reclaimableTotals(findings.items)!;
      const gives: GiveStat[] = [];
      if (totals.memMb > 0) gives.push({ id: 'mem', value: totals.memMb });
      if (totals.diskKnown && totals.diskMb > 0) gives.push({ id: 'disk', value: totals.diskMb });
      if (totals.startupItems > 0) gives.push({ id: 'startup', value: totals.startupItems });
      const undo = undoKind(recommended.map(i => defaultAction(i)!));
      return base('attention', 'warn', { count: recommended.length, gives, undo, checkedMs });
    }
  }
  if (input.watchCount > 0) return base('watch', 'warn', { count: input.watchCount, checkedMs });
  if (scanned && checkedMs !== null) {
    return base('clear', 'good', { count: findings.items.filter(i => i.status === 'present').length, checkedMs });
  }
  return input.hasGood ? base('clear', 'good') : base('ready', 'info');
}
