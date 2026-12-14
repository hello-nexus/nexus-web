import type { CleanupJob, ScanFindings } from '../../../api/wingmanScan';
import { jobFinished } from './scan/useCleanupRun';
import { defaultAction, reclaimableTotals, recommendedItems, undoKind, type UndoKind } from './scan/scanUtils';

export type HeroKind = 'checking' | 'cleaning' | 'cleaned' | 'never' | 'attention' | 'watch' | 'clear' | 'ready';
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

/** What the clean-up the page is showing did: still running, or finished with the measured amounts freed. */
export interface CleanupOutcome { running: boolean; done: number; freedMemMb: number; freedDiskMb: number }

export function cleanupOutcome(job: CleanupJob | null): CleanupOutcome | null {
  if (!job) return null;
  const running = !jobFinished(job);
  const sum = (pick: (a: CleanupJob['actions'][number]) => number | undefined) => job.actions.reduce((n, a) => n + (a.status === 'done' ? pick(a) ?? 0 : 0), 0);
  return { running, done: job.actions.filter(a => a.status === 'done').length, freedMemMb: sum(a => a.freedMemMb), freedDiskMb: sum(a => a.freedDiskMb) };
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
  /** The clean-up on screen, if any: its outcome leads until the user closes it. */
  cleanup?: CleanupOutcome | null;
}

const base = (kind: HeroKind, tone: HeroTone, over: Partial<HeroModel> = {}): HeroModel =>
  ({ kind, tone, count: 0, progress: null, gives: [], undo: null, checkedMs: null, ...over });

/** The one verdict Home and Scan lead with, from what the scan found and what else the PC reports. */
export function buildHero(input: HeroInput): HeroModel {
  const { findings } = input;
  const scanned = findings !== null && findings.supported;
  const checkedMs = scanned && findings.lastScanUtcMs > 0 ? findings.lastScanUtcMs : null;
  if (input.cleanup?.running) return base('cleaning', 'info', { checkedMs });
  if (input.cleanup && input.cleanup.done > 0) {
    const gives: GiveStat[] = [];
    if (input.cleanup.freedMemMb > 0) gives.push({ id: 'mem', value: input.cleanup.freedMemMb });
    if (input.cleanup.freedDiskMb > 0) gives.push({ id: 'disk', value: input.cleanup.freedDiskMb });
    return base('cleaned', 'good', { gives, checkedMs });
  }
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
