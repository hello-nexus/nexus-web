import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowLeft, ChartLine, Download, FileChartColumn, Film, Thermometer, Trash2 } from 'lucide-react';
import { Card } from '../../../components/common/Card/Card';
import { Button } from '../../../components/common/Button/Button';
import { ConfirmModal } from '../../../components/common/ConfirmModal/ConfirmModal';
import { EmptyState } from '../../../components/common/EmptyState/EmptyState';
import { NexusControlCard } from '../../../components/common/NexusControlCard/NexusControlCard';
import { StatTile } from '../../../components/common/StatTile/StatTile';
import { TimeSeriesChart } from '../../../components/common/TimeSeriesChart/TimeSeriesChart';
import type { TimeSeriesPoint } from '../../../components/common/TimeSeriesChart/timeSeriesChartUtils';
import {
  deleteGameReport,
  fetchGameReport,
  fetchGameReports,
  getGameReportsEnabled,
  setGameReportsEnabled,
  type GameReport,
  type GameReportSummary,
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
import { monitoringHistoryCovers, requestOpenMonitoringRange } from '../monitoring/monitoringRangeNav';
import { useMonitoringRetentionDays } from '../../../hooks/useMonitoringRetentionDays';
import styles from './FramesPage.module.scss';

/** The Frames page's Session Reports tab: every recorded game run, and one run's report. */
export function ReportsTab({ supported }: { supported: boolean }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reports, setReports] = useState<GameReportSummary[] | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const { t } = useTranslation();

  const load = () => fetchGameReports().then(r => setReports(r?.reports ?? []));

  useEffect(() => {
    let cancelled = false;
    fetchGameReports().then(r => { if (!cancelled) setReports(r?.reports ?? []); });
    getGameReportsEnabled().then(s => { if (!cancelled && s) setEnabled(s.enabled); });
    return () => { cancelled = true; };
  }, []);

  if (!supported) {
    return (
      <div className={styles.emptyWrap}>
        <EmptyState icon={<Film size={28} />} title={t('frames.unsupported')} />
      </div>
    );
  }
  if (selectedId) {
    return (
      <ReportDetail
        id={selectedId}
        onBack={() => setSelectedId(null)}
        onDeleted={() => { setSelectedId(null); void load(); }}
      />
    );
  }
  return (
    <ReportList
      reports={reports}
      enabled={enabled}
      onEnable={async () => { const r = await setGameReportsEnabled(true); if (r) setEnabled(r.enabled); }}
      onOpen={setSelectedId}
    />
  );
}

function ReportList({ reports, enabled, onEnable, onOpen }: {
  reports: GameReportSummary[] | null;
  enabled: boolean | null;
  onEnable: () => Promise<void>;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { numberFormat, dateFormat, timeFormat } = useUnitPrefs();
  const [enabling, setEnabling] = useState(false);

  if (reports === null) return null;
  if (reports.length === 0) {
    const handleEnable = async () => {
      setEnabling(true);
      try { await onEnable(); } finally { setEnabling(false); }
    };
    return (
      <div className={styles.emptyWrap}>
        <EmptyState
          hero
          icon={<FileChartColumn />}
          title={t('frames.reports.empty.title')}
          hint={t('frames.reports.empty.hint')}
          points={[
            { icon: <ChartLine />, text: t('frames.reports.empty.pointFps') },
            { icon: <Thermometer />, text: t('frames.reports.empty.pointHardware') },
            { icon: <Download />, text: t('frames.reports.empty.pointExport') },
          ]}
          action={enabled === false && (
            <NexusControlCard
              checked={enabling}
              disabled={enabling}
              icon={<FileChartColumn size={13} aria-hidden />}
              label={t('settings.localDataStore.reports.label')}
              onChange={handleEnable}
            />
          )}
        />
      </div>
    );
  }

  return (
    <div className={styles.sessionScroller}>
      {reports.map(r => (
        <Card key={r.id} compact onClick={() => onOpen(r.id)} ariaLabel={`${r.gameName} ${formatSessionDate(r.startedUtcMs, dateFormat, timeFormat)}`} className={styles.sessionCard}>
          <div className={styles.sessionRow}>
            <span className={styles.sessionMain}>
              <span>{r.gameName}</span>
              <span className={styles.sessionMeta}>
                {`${formatSessionDate(r.startedUtcMs, dateFormat, timeFormat)} - ${formatDurationMinutes((r.endedUtcMs - r.startedUtcMs) / 1000)}`}
              </span>
            </span>
            <span className={styles.sessionStats}>
              {r.avgFps !== null && <span>{localizeNumbers(t('steam.fps.sessionAvg', { value: Math.round(r.avgFps) }), numberFormat)}</span>}
              {r.low1Fps !== null && <span>{t('steam.stat.fps1pctLow')} {localizeNumbers(`${Math.round(r.low1Fps)}`, numberFormat)}</span>}
            </span>
          </div>
        </Card>
      ))}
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

function ReportDetail({ id, onBack, onDeleted }: { id: string; onBack: () => void; onDeleted: () => void }) {
  const { t } = useTranslation();
  const retentionDays = useMonitoringRetentionDays();
  const { numberFormat, timeFormat, dateFormat, monitoringTempUnit } = useUnitPrefs();
  const [report, setReport] = useState<GameReport | null | undefined>(undefined);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReport(undefined);
    fetchGameReport(id).then(r => { if (!cancelled) setReport(r); });
    return () => { cancelled = true; };
  }, [id]);

  const charts = useMemo(() => chartSpecs(numberFormat, monitoringTempUnit), [numberFormat, monitoringTempUnit]);

  if (report === undefined) return null;

  const exportCsv = () => {
    if (!report) return;
    void saveBlobToFile(new Blob([gameReportCsv(report)], { type: 'text/csv' }), gameReportFileName(report), [{ description: 'CSV', accept: { 'text/csv': ['.csv'] } }]);
  };

  const remove = async () => {
    setDeleting(true);
    await deleteGameReport(id);
    setDeleting(false);
    setConfirmDelete(false);
    onDeleted();
  };

  return (
    <div className={styles.detail}>
      <div className={styles.detailTopBar}>
        <Button size="sm" tone="ghost" icon={<ArrowLeft size={14} />} onClick={onBack}>
          {t('steam.action.back')}
        </Button>
        <h2 className={styles.detailTitle}>{report?.gameName ?? ''}</h2>
        {report && (
          <>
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
          </>
        )}
      </div>

      {!report ? (
        <EmptyState compact title={t('frames.reports.missing')} />
      ) : (
        <>
          <section className={styles.statsRow}>
            <StatTile label={t('frames.reports.stat.started')} value={formatSessionDate(report.startedUtcMs, dateFormat, timeFormat)} />
            <StatTile label={t('frames.reports.stat.duration')} value={formatDurationMinutes((report.endedUtcMs - report.startedUtcMs) / 1000)} />
            <StatTile label={t('frames.reports.stat.inGame')} value={formatDurationMinutes(report.focusedSec)} />
            {report.avgFps !== null && <StatTile label={t('steam.stat.fpsAvg')} value={localizeNumbers(`${Math.round(report.avgFps)}`, numberFormat)} />}
            {report.low1Fps !== null && <StatTile label={t('steam.stat.fps1pctLow')} value={localizeNumbers(`${Math.round(report.low1Fps)}`, numberFormat)} />}
            {report.maxCpuTemp !== null && <StatTile label={t('frames.reports.stat.maxCpuTemp')} value={formatTemp(report.maxCpuTemp, monitoringTempUnit, numberFormat)} />}
            {report.maxGpuTemp !== null && <StatTile label={t('frames.reports.stat.maxGpuTemp')} value={formatTemp(report.maxGpuTemp, monitoringTempUnit, numberFormat)} />}
          </section>
          {report.away.length > 0 && <p className={styles.reportNote}>{t('frames.reports.awayNote')}</p>}
          <div className={styles.reportCharts}>
            {charts.map(spec => <ReportChart key={spec.titleKey} report={report} spec={spec} timeFormat={timeFormat} />)}
          </div>
        </>
      )}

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
