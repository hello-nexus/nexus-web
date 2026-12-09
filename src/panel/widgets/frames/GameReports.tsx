import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, Trash2 } from 'lucide-react';
import { Card } from '../../../components/common/Card/Card';
import { Button } from '../../../components/common/Button/Button';
import {
  fetchGameReport,
  type FpsSession,
  type GameReport,
} from '../../../api/fps';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { chartSpecs, pointsOf, reportLeftLanePx } from './reportCharts';
import { ReportChart } from './ReportChart';
import { captureStats } from './reportSummary';
import { ExportReportButton } from './ExportReportButton';
import { hasHardwareSeries } from './sessionReportMatch';
import { monitoringHistoryCovers, requestOpenMonitoringRange } from '../monitoring/monitoringRangeNav';
import { useMonitoringRetentionDays } from '../../../hooks/useMonitoringRetentionDays';
import styles from './FramesPage.module.scss';

/**
 * The right side of a selected session in a game's Session Captures: the
 * report's stats and every graph when the session has hardware data, else
 * the `fallback` (the plain FPS timeline) for a session with no report or
 * one that only recorded FPS.
 */
export function SessionCapture({ session, reportId, fallback, onDelete }: {
  session: FpsSession;
  reportId: string | null;
  fallback: ReactNode;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const retentionDays = useMonitoringRetentionDays();
  const { numberFormat, timeFormat, dateFormat, monitoringTempUnit } = useUnitPrefs();
  const [loaded, setLoaded] = useState<{ id: string; report: GameReport | null } | null>(null);

  useEffect(() => {
    if (!reportId) return;
    let cancelled = false;
    fetchGameReport(reportId).then(r => { if (!cancelled) setLoaded({ id: reportId, report: r }); });
    return () => { cancelled = true; };
  }, [reportId]);

  const charts = useMemo(() => chartSpecs(numberFormat, monitoringTempUnit), [numberFormat, monitoringTempUnit]);

  if (!reportId) return <>{fallback}</>;
  if (loaded?.id !== reportId) return null;
  const report = loaded.report;
  if (!report || !hasHardwareSeries(report)) return <>{fallback}</>;
  // A chart with no data is dropped here, so an old report without frametime
  // series leaves no empty slot or stray gap.
  const shown = charts.filter(spec => spec.series.some(s => pointsOf(report, s.id, spec.convert).length > 0));
  const leftLanePx = reportLeftLanePx(report, shown);
  const wide = shown.filter(spec => spec.height !== undefined);
  const grid = shown.filter(spec => spec.height === undefined);

  return (
    <div className={styles.captureCol}>
      <div className={styles.captureActions}>
        {monitoringHistoryCovers(report.endedUtcMs, retentionDays) && (
          <Button size="sm" tone="neutral" icon={<Activity size={14} />} onClick={() => requestOpenMonitoringRange(report.startedUtcMs, report.endedUtcMs, retentionDays)}>
            {t('frames.viewInMonitoring')}
          </Button>
        )}
        <ExportReportButton session={session} gameName={report.gameName} reportId={reportId} />
        <Button size="sm" tone="danger" icon={<Trash2 size={14} />} onClick={onDelete}>
          {t('frames.reports.delete')}
        </Button>
      </div>

      <Card>
        <dl className={styles.captureStats}>
          {captureStats({
            startedUtcMs: report.startedUtcMs,
            durationSec: (report.endedUtcMs - report.startedUtcMs) / 1000,
            avgFps: report.avgFps,
            low1Fps: report.low1Fps,
            maxCpuTemp: report.maxCpuTemp,
            maxGpuTemp: report.maxGpuTemp,
            fullscreen: session.fullscreen,
            capped: session.capped,
          }, t, { numberFormat, tempUnit: monitoringTempUnit, dateFormat, timeFormat }).map(stat => (
            <CaptureStat key={stat.key} label={stat.label} value={stat.value} />
          ))}
        </dl>
      </Card>
      <div className={styles.reportCharts}>
        {wide.map(spec => <ReportChart key={spec.titleKey} report={report} spec={spec} timeFormat={timeFormat} leftLanePx={leftLanePx} />)}
        {grid.length > 0 && (
          <div className={styles.reportGrid}>
            {grid.map(spec => <ReportChart key={spec.titleKey} report={report} spec={spec} timeFormat={timeFormat} leftLanePx={leftLanePx} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function CaptureStat({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.captureStat}>
      <dt className={styles.captureStatLabel}>{label}</dt>
      <dd className={styles.captureStatValue}>{value}</dd>
    </div>
  );
}
