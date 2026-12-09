import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, Download, Trash2 } from 'lucide-react';
import { Card } from '../../../components/common/Card/Card';
import { Button } from '../../../components/common/Button/Button';
import { ConfirmModal } from '../../../components/common/ConfirmModal/ConfirmModal';
import { InfoList, InfoRow } from '../../../components/common/InfoList/InfoList';
import { TimeSeriesChart } from '../../../components/common/TimeSeriesChart/TimeSeriesChart';
import type { TimeSeriesPoint } from '../../../components/common/TimeSeriesChart/timeSeriesChartUtils';
import {
  deleteGameReport,
  fetchGameReport,
  type GameReport,
} from '../../../api/fps';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { saveBlobToFile } from '../../../lib/saveFile';
import {
  convertTemperature, localizeNumbers, tempUnitSymbol,
  type NumberFormat, type TempUnit, type TimeFormat,
} from '../../../lib/units';
import { formatClockGhz, formatDurationMinutes, formatSessionDate, reportTickFormat } from './framesFormat';
import { gameReportCsv, gameReportFileName } from './gameReportCsv';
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
export function SessionCapture({ reportId, fallback, onDeleted }: {
  reportId: string | null;
  fallback: ReactNode;
  onDeleted: (reportId: string) => void;
}) {
  const { t } = useTranslation();
  const retentionDays = useMonitoringRetentionDays();
  const { numberFormat, timeFormat, dateFormat, monitoringTempUnit } = useUnitPrefs();
  const [loaded, setLoaded] = useState<{ id: string; report: GameReport | null } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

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

  const exportCsv = () => {
    void saveBlobToFile(new Blob([gameReportCsv(report)], { type: 'text/csv' }), gameReportFileName(report), [{ description: 'CSV', accept: { 'text/csv': ['.csv'] } }]);
  };

  const remove = async () => {
    setDeleting(true);
    await deleteGameReport(report.id);
    setDeleting(false);
    setConfirmDelete(false);
    onDeleted(report.id);
  };

  return (
    <div className={styles.captureCol}>
      <div className={styles.captureActions}>
        {monitoringHistoryCovers(report.endedUtcMs, retentionDays) && (
          <Button size="sm" tone="neutral" icon={<Activity size={14} />} onClick={() => requestOpenMonitoringRange(report.startedUtcMs, report.endedUtcMs, retentionDays)}>
            {t('frames.viewInMonitoring')}
          </Button>
        )}
        <Button size="sm" tone="neutral" icon={<Download size={14} />} onClick={exportCsv}>
          {t('frames.reports.export')}
        </Button>
        <Button size="sm" tone="danger" icon={<Trash2 size={14} />} onClick={() => setConfirmDelete(true)}>
          {t('frames.reports.delete')}
        </Button>
      </div>

      <InfoList>
        <InfoRow label={t('frames.reports.stat.started')} value={formatSessionDate(report.startedUtcMs, dateFormat, timeFormat)} />
        <InfoRow label={t('frames.reports.stat.duration')} value={formatDurationMinutes((report.endedUtcMs - report.startedUtcMs) / 1000)} />
        <InfoRow label={t('frames.reports.stat.inGame')} value={formatDurationMinutes(report.focusedSec)} />
        {report.avgFps !== null && <InfoRow label={t('steam.stat.fpsAvg')} value={localizeNumbers(`${Math.round(report.avgFps)}`, numberFormat)} />}
        {report.low1Fps !== null && <InfoRow label={t('steam.stat.fps1pctLow')} value={localizeNumbers(`${Math.round(report.low1Fps)}`, numberFormat)} />}
        {report.maxCpuTemp !== null && <InfoRow label={t('frames.reports.stat.maxCpuTemp')} value={formatTemp(report.maxCpuTemp, monitoringTempUnit, numberFormat)} />}
        {report.maxGpuTemp !== null && <InfoRow label={t('frames.reports.stat.maxGpuTemp')} value={formatTemp(report.maxGpuTemp, monitoringTempUnit, numberFormat)} />}
      </InfoList>
      {report.away.length > 0 && <p className={styles.reportNote}>{t('frames.reports.awayNote')}</p>}
      <div className={styles.reportCharts}>
        {charts.map(spec => <ReportChart key={spec.titleKey} report={report} spec={spec} timeFormat={timeFormat} />)}
      </div>

      <ConfirmModal
        open={confirmDelete}
        title={t('frames.reports.deleteConfirmTitle')}
        message={t('frames.reports.deleteConfirmMessage')}
        confirmLabel={t('frames.reports.delete')}
        confirmDisabled={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

interface ChartSpec {
  titleKey: string;
  series: { id: string; nameKey: string; color: string }[];
  format: (v: number) => string;
  convert?: (v: number) => number;
  yDomain?: readonly [number | null, number | null];
}

function ReportChart({ report, spec, timeFormat }: { report: GameReport; spec: ChartSpec; timeFormat: TimeFormat }) {
  const { t } = useTranslation();
  const series = spec.series
    .map(s => ({ id: s.id, name: t(s.nameKey), color: s.color, points: pointsOf(report, s.id, spec.convert) }))
    .filter(s => s.points.length > 0);
  if (series.length === 0) return null;
  return (
    <Card title={t(spec.titleKey)}>
      <TimeSeriesChart
        series={series}
        height={160}
        domain={[report.startedUtcMs, report.endedUtcMs]}
        bands={report.away.map(b => ({ startT: b.startUtcMs, endT: b.endUtcMs, color: 'var(--text-dim)' }))}
        valueFormat={spec.format}
        yDomain={spec.yDomain}
        xTickCount={REPORT_TICKS}
        xTickFormat={reportTickFormat(report.endedUtcMs - report.startedUtcMs, REPORT_TICKS, timeFormat)}
        avgLabel={t('monitoring.history.avg')}
        maxLabel={t('monitoring.history.max')}
      />
    </Card>
  );
}

function pointsOf(report: GameReport, id: string, convert?: (v: number) => number): TimeSeriesPoint[] {
  const values = report.series[id] ?? [];
  const stepMs = report.stepSec * 1000;
  const points: TimeSeriesPoint[] = [];
  values.forEach((v, i) => {
    if (v === null) return;
    const value = convert ? convert(v) : v;
    points.push({ t: report.startedUtcMs + i * stepMs, avg: value, max: value });
  });
  return points;
}

const REPORT_TICKS = 3;

function chartSpecs(numberFormat: NumberFormat, tempUnit: TempUnit): ChartSpec[] {
  const unit = (suffix: string, digits = 0) => (v: number) =>
    localizeNumbers(`${v.toFixed(digits)} ${suffix}`, numberFormat);
  return [
    {
      titleKey: 'frames.reports.chart.fps',
      series: [
        { id: 'fps', nameKey: 'frames.reports.series.fps', color: 'var(--accent)' },
        { id: 'fps.low1', nameKey: 'steam.stat.fps1pctLow', color: 'var(--warn)' },
      ],
      format: unit('FPS'),
      yDomain: [0, null],
    },
    {
      titleKey: 'frames.reports.chart.load',
      series: [
        { id: 'cpu.load', nameKey: 'frames.reports.series.cpu', color: 'var(--accent)' },
        { id: 'gpu.load', nameKey: 'frames.reports.series.gpu', color: 'var(--chart-line-alt)' },
      ],
      format: unit('%'),
      yDomain: [0, 100],
    },
    {
      titleKey: 'frames.reports.chart.temp',
      series: [
        { id: 'cpu.temp', nameKey: 'frames.reports.series.cpu', color: 'var(--accent)' },
        { id: 'gpu.temp', nameKey: 'frames.reports.series.gpu', color: 'var(--chart-line-alt)' },
      ],
      format: v => localizeNumbers(`${Math.round(v)}${tempUnitSymbol(tempUnit)}`, numberFormat),
      convert: v => convertTemperature(v, tempUnit),
    },
    {
      titleKey: 'frames.reports.chart.clock',
      series: [
        { id: 'cpu.clock', nameKey: 'frames.reports.series.cpu', color: 'var(--accent)' },
        { id: 'gpu.clock', nameKey: 'frames.reports.series.gpu', color: 'var(--chart-line-alt)' },
      ],
      format: v => localizeNumbers(formatClockGhz(v), numberFormat),
      yDomain: [0, null],
    },
    {
      titleKey: 'frames.reports.chart.power',
      series: [
        { id: 'cpu.power', nameKey: 'frames.reports.series.cpu', color: 'var(--accent)' },
        { id: 'gpu.power', nameKey: 'frames.reports.series.gpu', color: 'var(--chart-line-alt)' },
      ],
      format: unit('W'),
      yDomain: [0, null],
    },
    {
      titleKey: 'frames.reports.chart.memory',
      series: [
        { id: 'ram.used', nameKey: 'frames.reports.series.ram', color: 'var(--accent)' },
        { id: 'gpu.vram', nameKey: 'frames.reports.series.vram', color: 'var(--chart-line-alt)' },
      ],
      format: v => localizeNumbers(`${(v / 1024).toFixed(1)} GB`, numberFormat),
      yDomain: [0, null],
    },
  ];
}

function formatTemp(celsius: number, unit: TempUnit, numberFormat: NumberFormat): string {
  return localizeNumbers(`${Math.round(convertTemperature(celsius, unit))}${tempUnitSymbol(unit)}`, numberFormat);
}
