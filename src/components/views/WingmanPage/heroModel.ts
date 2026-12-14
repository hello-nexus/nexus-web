import type { CleanupJob, ScanFindings } from '../../../api/wingmanScan';
import { jobFinished } from './scan/useCleanupRun';
import { defaultAction, hasSpeedImpact, judgement, reclaimableTotals, recommendedItems, undoKind, unjudgedCount, type UndoKind } from './scan/scanUtils';

export type HeroKind = 'locked' | 'looking' | 'checking' | 'cleaning' | 'cleaned' | 'cleanedPartial' | 'never' | 'attention' | 'clear';
export type HeroTone = 'good' | 'warn' | 'info';

export interface GiveStat { id: 'mem' | 'disk' | 'startup'; value: number }

export interface HeroModel {
  kind: HeroKind;
  tone: HeroTone;
  /** Items to clean up for attention, apps checked for clear, steps finished for a clean-up outcome. */
  count: number;
  /** Steps that could not be finished, for a partial clean-up outcome. */
  failed: number;
  progress: number | null;
  gives: GiveStat[];
  undo: UndoKind | null;
  /** When the scan last finished; null when it has not or the scan is not available here. */
  checkedMs: number | null;
  /** Looking only: how many apps are still unjudged. */
  unjudged: number;
  /** Attention only: some item gives back memory or stops starting with the PC. */
  impact: boolean;
  /** Cleaning only: a removal is in the batch, which can wait on a vendor uninstaller. */
  removal: boolean;
}

/** What the clean-up the page is showing did: still running, or finished with the measured amounts freed. */
export interface CleanupOutcome {
  running: boolean;
  done: number;
  failed: number;
  /** A step waits on the user, so the batch is not an outcome yet. */
  needsUser: number;
  removal: boolean;
  freedMemMb: number;
  freedDiskMb: number;
}

const REMOVALS: readonly string[] = ['uninstall', 'remove-store-app'];

/** A lost job is not shown as running: the service stopped answering for it, so the page says nothing about its result. */
export function cleanupOutcome(job: CleanupJob | null, lost = false): CleanupOutcome | null {
  if (!job || lost) return null;
  const count = (status: string) => job.actions.filter(a => a.status === status).length;
  const sum = (pick: (a: CleanupJob['actions'][number]) => number | undefined) => job.actions.reduce((n, a) => n + (a.status === 'done' ? pick(a) ?? 0 : 0), 0);
  return {
    running: !jobFinished(job),
    done: count('done'),
    failed: count('failed'),
    needsUser: count('needs-user'),
    removal: job.actions.some(a => REMOVALS.includes(a.action)),
    freedMemMb: sum(a => a.freedMemMb),
    freedDiskMb: sum(a => a.freedDiskMb),
  };
}

export interface HeroInput {
  /** Null while loading, unavailable or failed. */
  findings: ScanFindings | null;
  running: boolean;
  progress: number | null;
  /** The clean-up on screen, if any: its outcome leads until the user closes it. */
  cleanup?: CleanupOutcome | null;
}

const base = (kind: HeroKind, tone: HeroTone, over: Partial<HeroModel> = {}): HeroModel =>
  ({ kind, tone, count: 0, failed: 0, progress: null, gives: [], undo: null, checkedMs: null, unjudged: 0, impact: false, removal: false, ...over });

function outcomeHero(c: CleanupOutcome, checkedMs: number | null): HeroModel | null {
  if (c.running) return base('cleaning', 'info', { checkedMs, removal: c.removal });
  if (c.done === 0 || c.needsUser > 0) return null;
  const gives: GiveStat[] = [];
  if (c.freedMemMb > 0) gives.push({ id: 'mem', value: c.freedMemMb });
  if (c.freedDiskMb > 0) gives.push({ id: 'disk', value: c.freedDiskMb });
  return c.failed > 0
    ? base('cleanedPartial', 'info', { count: c.done, failed: c.failed, gives, checkedMs })
    : base('cleaned', 'good', { count: c.done, gives, checkedMs });
}

/** The verdict on the app scan; null when there is no scan data to speak of. The verdict covers the apps only, never the whole PC. */
export function buildHero(input: HeroInput): HeroModel | null {
  const { findings } = input;
  const scanned = findings !== null && findings.supported;
  const checkedMs = scanned && findings.lastScanUtcMs > 0 ? findings.lastScanUtcMs : null;
  const outcome = input.cleanup ? outcomeHero(input.cleanup, checkedMs) : null;
  if (outcome) return outcome;
  if (input.running) return base('checking', 'info', { progress: input.progress, checkedMs });
  if (!scanned) return null;
  if (checkedMs === null) return base('never', 'info');
  const weighed = judgement(findings.items);
  if (weighed === 'locked') return base('locked', 'info', { checkedMs });
  if (weighed === 'looking') return base('looking', 'info', { checkedMs, unjudged: unjudgedCount(findings.items) });
  const recommended = recommendedItems(findings.items);
  if (recommended.length > 0) {
    const totals = reclaimableTotals(findings.items)!;
    const gives: GiveStat[] = [];
    if (totals.memMb > 0) gives.push({ id: 'mem', value: totals.memMb });
    if (totals.diskKnown && totals.diskMb > 0) gives.push({ id: 'disk', value: totals.diskMb });
    if (totals.startupItems > 0) gives.push({ id: 'startup', value: totals.startupItems });
    const undo = undoKind(recommended.map(i => defaultAction(i)!));
    return base('attention', 'warn', { count: recommended.length, gives, undo, checkedMs, impact: hasSpeedImpact(findings.items) });
  }
  return base('clear', 'good', { count: findings.items.filter(i => i.status === 'present').length, checkedMs });
}
