import { Card } from '../../../components/common/Card/Card';
import { TimeSeriesChart } from '../../../components/common/TimeSeriesChart/TimeSeriesChart';
import type { GameReport } from '../../../api/fps';
import { useTranslation } from '../../../lib/i18n';
import type { TimeFormat } from '../../../lib/units';
import { formatDurationMinutes, reportTickFormat } from './framesFormat';
import { GRID_CHART_HEIGHT, REPORT_TICKS, REPORT_Y_TICKS, reportChartSeries, type ChartSpec } from './reportCharts';

/** One graph of a game report, shared by the in-app Session Captures and the exported report viewer. */
export function ReportChart({ report, spec, timeFormat, leftLanePx }: { report: GameReport; spec: ChartSpec; timeFormat: TimeFormat; leftLanePx: number }) {
  const { t } = useTranslation();
  const series = reportChartSeries(report, spec, t);
  if (series.length === 0) return null;
  return (
    <Card title={t(spec.titleKey)}>
      <TimeSeriesChart
        series={series}
        height={spec.height ?? GRID_CHART_HEIGHT}
        domain={[report.startedUtcMs, report.endedUtcMs]}
        bands={report.away.map(b => ({ startT: b.startUtcMs, endT: b.endUtcMs, color: 'var(--text-dim)', label: t('frames.reports.away'), detail: formatAwayDuration((b.endUtcMs - b.startUtcMs) / 1000, s => t('diagnostics.duration.seconds', { s })) }))}
        valueFormat={spec.format}
        yDomain={spec.yDomain}
        yTickCount={REPORT_Y_TICKS}
        minLeftGutterPx={leftLanePx}
        stepSeconds={report.stepSec}
        xTickCount={REPORT_TICKS}
        xTickFormat={reportTickFormat(report.endedUtcMs - report.startedUtcMs, REPORT_TICKS, timeFormat)}
      />
    </Card>
  );
}


/** An away span's length; seconds under a minute so a quick alt-tab does not read as 0m. */
function formatAwayDuration(sec: number, formatSeconds: (s: number) => string): string {
  const whole = Math.max(1, Math.round(sec));
  return whole < 60 ? formatSeconds(whole) : formatDurationMinutes(sec);
}
