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

/** One Session Captures row: a whole game run (every focus-split session its report covers) or a single report-less session. */
export interface CaptureRow {
  /** The report's id for a run, else the lone session's id. */
  id: string;
  report: GameReportSummary | null;
  /** The run's sessions, earliest first. */
  sessions: FpsSession[];
  startedUtcMs: number;
  endedUtcMs: number;
  durationSec: number;
  avgFps: number;
}

/**
 * Sessions that match the same report collapse into one row spanning the
 * report; a session with no report stays a row of its own. Newest first.
 */
export function groupCaptureRows(sessions: FpsSession[], gameKey: string, reports: GameReportSummary[]): CaptureRow[] {
  const byReport = new Map<string, { report: GameReportSummary; sessions: FpsSession[] }>();
  const rows: CaptureRow[] = [];
  for (const s of sessions) {
    const report = matchReport(s, gameKey, reports);
    if (!report) {
      rows.push({ id: s.id, report: null, sessions: [s], startedUtcMs: s.startedUtcMs, endedUtcMs: s.endedUtcMs, durationSec: s.focusedSec, avgFps: s.avgFps });
      continue;
    }
    const group = byReport.get(report.id);
    if (group) group.sessions.push(s);
    else byReport.set(report.id, { report, sessions: [s] });
  }
  for (const { report, sessions: members } of byReport.values()) {
    members.sort((a, b) => a.startedUtcMs - b.startedUtcMs);
    // Weighted by focused time so a short alt-tab fragment does not count as much as a long stretch.
    const focused = members.reduce((sum, m) => sum + m.focusedSec, 0);
    const mean = focused > 0 ? members.reduce((sum, m) => sum + m.avgFps * m.focusedSec, 0) / focused : members[0].avgFps;
    rows.push({
      id: report.id, report, sessions: members,
      startedUtcMs: report.startedUtcMs, endedUtcMs: report.endedUtcMs,
      durationSec: (report.endedUtcMs - report.startedUtcMs) / 1000,
      avgFps: report.avgFps ?? mean,
    });
  }
  return rows.sort((a, b) => b.startedUtcMs - a.startedUtcMs);
}
