import type { GameReport } from '../../../api/fps';

/** One row per step: ISO time, whether the game had focus at the step's middle, then every series in the report's own order. */
export function gameReportCsv(report: GameReport): string {
  const ids = Object.keys(report.series);
  const steps = Math.max(0, ...ids.map(id => report.series[id].length));
  const stepMs = report.stepSec * 1000;
  const lines = [['time', 'focused', ...ids].join(',')];
  for (let i = 0; i < steps; i++) {
    const t = report.startedUtcMs + i * stepMs;
    const mid = t + stepMs / 2;
    const away = report.away.some(b => mid >= b.startUtcMs && mid < b.endUtcMs);
    const values = ids.map(id => {
      const v = report.series[id][i];
      return v === null || v === undefined ? '' : String(v);
    });
    lines.push([new Date(t).toISOString(), away ? '0' : '1', ...values].join(','));
  }
  return lines.join('\n') + '\n';
}

/** A file name safe on every OS: the game name's letters and digits plus the start date. */
export function gameReportFileName(report: GameReport): string {
  const name = report.gameName.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'game';
  return `${name}-${new Date(report.startedUtcMs).toISOString().slice(0, 10)}.csv`;
}
