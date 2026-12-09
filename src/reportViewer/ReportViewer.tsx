import { useMemo, useState } from 'react';
import { Card } from '../components/common/Card/Card';
import { Tabs } from '../components/common/Tabs/Tabs';
import { TimeSeriesChart } from '../components/common/TimeSeriesChart/TimeSeriesChart';
import { useTranslation } from '../lib/i18n';
import { localizeNumbers } from '../lib/units';
import { formatDurationMinutes, formatSessionDate, reportTickFormat } from '../panel/widgets/frames/framesFormat';
import { ReportChart } from '../panel/widgets/frames/ReportChart';
import { chartSpecs, REPORT_TICKS, reportLeftLanePx } from '../panel/widgets/frames/reportCharts';
import { captureStats } from '../panel/widgets/frames/reportSummary';
import type { GameReport } from '../api/fps';
import type { ReportPayload, ReportSpecs } from './payload';
import { viewerTabs, type ViewerTab } from './viewerTabs';
import styles from './ReportViewer.module.scss';

/**
 * The standalone report page: header, PC specs, capture summary, then the graphs in tabs. Everything it
 * shows comes from the embedded payload; it makes no request.
 */
export function ReportViewer({ payload }: { payload: ReportPayload }) {
  const { t } = useTranslation();
  const { prefs, session, report, specs } = payload;
  const [activeKey, setActiveKey] = useState<string>('overview');

  const tabs = useMemo(
    () => (report ? viewerTabs(report, chartSpecs(prefs.numberFormat, prefs.tempUnit)) : []),
    [report, prefs.numberFormat, prefs.tempUnit],
  );
  const active = tabs.find(tab => tab.key === activeKey) ?? tabs[0];

  const startedUtcMs = report?.startedUtcMs ?? session.startedUtcMs;
  const endedUtcMs = report?.endedUtcMs ?? session.endedUtcMs;
  const stats = captureStats({
    startedUtcMs,
    durationSec: (endedUtcMs - startedUtcMs) / 1000,
    avgFps: report ? report.avgFps : session.avgFps,
    low1Fps: report ? report.low1Fps : session.p1Fps,
    maxCpuTemp: report?.maxCpuTemp ?? null,
    maxGpuTemp: report?.maxGpuTemp ?? null,
    fullscreen: session.fullscreen,
    capped: session.capped,
  }, t, prefs);

  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <div>
          <h1 className={styles.title}>{payload.gameName}</h1>
          <p className={styles.meta}>
            {formatSessionDate(startedUtcMs, prefs.dateFormat, prefs.timeFormat)}
            {', '}
            {formatDurationMinutes((endedUtcMs - startedUtcMs) / 1000)}
          </p>
        </div>
        <p className={styles.made}>{t('reportViewer.madeWith')}</p>
      </header>

      <div className={styles.topRow}>
        <SpecsCard specs={specs} payload={payload} />
        <Card title={t('reportViewer.summary')}>
          <dl className={styles.facts}>
            {stats.map(stat => <Fact key={stat.key} label={stat.label} value={stat.value} />)}
          </dl>
        </Card>
      </div>

      {report && active ? (
        <>
          {tabs.length > 1 && (
            <Tabs
              tabs={tabs.map(tab => ({ key: tab.key, label: t(tab.labelKey) }))}
              activeKey={active.key}
              onChange={setActiveKey}
              ariaLabel={t('reportViewer.tabsLabel')}
            />
          )}
          <TabCharts key={active.key} tab={active} report={report} timeFormat={prefs.timeFormat} />
        </>
      ) : (
        <FpsOnlyChart payload={payload} />
      )}
    </main>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.fact}>
      <dt className={styles.factLabel}>{label}</dt>
      <dd className={styles.factValue}>{value}</dd>
    </div>
  );
}

function SpecsCard({ specs, payload }: { specs: ReportSpecs | null; payload: ReportPayload }) {
  const { t } = useTranslation();
  const { session, prefs } = payload;
  const rows: { key: string; label: string; values: string[] }[] = [];
  if (specs) {
    if (specs.cpu) rows.push({ key: 'cpu', label: t('devices.specs.row.processor'), values: [specs.cpu] });
    if (specs.gpus.length > 0) rows.push({ key: 'gpu', label: t('devices.specs.row.graphicsCard'), values: specs.gpus });
    if (specs.memory) rows.push({ key: 'memory', label: t('devices.specs.row.memory'), values: [specs.memory] });
    if (specs.motherboard) rows.push({ key: 'board', label: t('devices.specs.row.motherboard'), values: [specs.motherboard] });
    if (specs.drives.length > 0) rows.push({ key: 'storage', label: t('devices.specs.row.storage'), values: specs.drives });
    if (specs.os) rows.push({ key: 'os', label: t('devices.specs.row.osBuild'), values: [specs.os] });
  }
  if (session.dispW > 0 && session.dispH > 0) {
    const resolution = localizeNumbers(`${session.dispW}×${session.dispH}`, prefs.numberFormat);
    const hz = session.refreshHz > 0 ? ` @ ${localizeNumbers(`${session.refreshHz}`, prefs.numberFormat)} Hz` : '';
    rows.push({ key: 'display', label: t('devices.specs.row.monitor'), values: [`${resolution}${hz}`] });
  }
  if (rows.length === 0) return null;
  return (
    <Card
      title={t('reportViewer.specs.title')}
      subtitle={specs ? t('reportViewer.specs.asOf', { date: formatSessionDate(payload.exportedUtcMs, prefs.dateFormat, prefs.timeFormat) }) : undefined}
    >
      <dl className={styles.specs}>
        {rows.map(row => (
          <div key={row.key} className={styles.spec}>
            <dt className={styles.factLabel}>{row.label}</dt>
            <dd className={styles.specValue}>
              {row.values.map((value, i) => <span key={i} className={styles.specLine}>{value}</span>)}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function TabCharts({ tab, report, timeFormat }: { tab: ViewerTab; report: GameReport; timeFormat: ReportPayload['prefs']['timeFormat'] }) {
  const leftLanePx = useMemo(() => reportLeftLanePx(report, tab.charts), [report, tab.charts]);
  const wide = tab.charts.filter(spec => spec.height !== undefined);
  const grid = tab.charts.filter(spec => spec.height === undefined);
  return (
    <div className={styles.charts}>
      {wide.map(spec => <ReportChart key={spec.titleKey} report={report} spec={spec} timeFormat={timeFormat} leftLanePx={leftLanePx} />)}
      {grid.length > 0 && (
        <div className={styles.grid}>
          {grid.map(spec => <ReportChart key={spec.titleKey} report={report} spec={spec} timeFormat={timeFormat} leftLanePx={leftLanePx} />)}
        </div>
      )}
    </div>
  );
}

/** A recording with no report: its FPS timeline alone, as the app shows it. */
function FpsOnlyChart({ payload }: { payload: ReportPayload }) {
  const { t } = useTranslation();
  const { session, prefs, fpsPoints } = payload;
  if (!fpsPoints || fpsPoints.length === 0) {
    return <p className={styles.note}>{t('frames.timeline.noData')}</p>;
  }
  return (
    <div className={styles.charts}>
      <Card title={t('frames.reports.chart.fps')}>
        <TimeSeriesChart
          // eslint-disable-next-line i18next/no-literal-string -- internal series id and CSS variable token, not prose
          series={[{ id: 'fps', name: t('frames.reports.series.fps'), color: 'var(--accent)', points: fpsPoints }]}
          height={200}
          domain={[session.startedUtcMs, session.endedUtcMs]}
          valueFormat={v => localizeNumbers(`${Math.round(v)} FPS`, prefs.numberFormat)}
          xTickCount={REPORT_TICKS}
          xTickFormat={reportTickFormat(session.endedUtcMs - session.startedUtcMs, REPORT_TICKS, prefs.timeFormat)}
          avgLabel={t('monitoring.history.avg')}
          maxLabel={t('monitoring.history.max')}
          showLegend={false}
          fillGradient
        />
      </Card>
    </div>
  );
}
