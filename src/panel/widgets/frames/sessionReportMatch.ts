import type { FpsSession, GameReport, GameReportSummary } from '../../../api/fps';

/**
 * The report covering a recorded session: same game, the largest time
 * overlap. A session has no report when reports were off or the run was too
 * short to record one.
 */
export function matchReport(
  session: Pick<FpsSession, 'startedUtcMs' | 'endedUtcMs'>,
  gameKey: string,
  reports: GameReportSummary[],
): GameReportSummary | null {
  let best: GameReportSummary | null = null;
  let bestOverlap = 0;
  for (const r of reports) {
    if (r.gameKey !== gameKey) continue;
    const overlap = Math.min(r.endedUtcMs, session.endedUtcMs) - Math.max(r.startedUtcMs, session.startedUtcMs);
    if (overlap > bestOverlap) {
      best = r;
      bestOverlap = overlap;
    }
  }
  return best;
}

const FPS_SERIES = new Set(['fps', 'fps.low1', 'frametime', 'frametime.max']);

/** Whether the report recorded anything besides the frame series (fps and frametime). */
export function hasHardwareSeries(report: Pick<GameReport, 'series'>): boolean {
  return Object.entries(report.series).some(([id, values]) => !FPS_SERIES.has(id) && values.some(v => v !== null));
}
