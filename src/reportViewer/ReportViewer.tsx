import { useCallback, useMemo, useState } from 'react';
import { LayoutDashboard } from 'lucide-react';
import { NexusMark } from '../components/icons/NexusBrand';
import { SystemSpecsPanel } from '../components/common/SystemSpecsPanel/SystemSpecsPanel';
import { EmptyState } from '../components/common/EmptyState/EmptyState';
import { Card } from '../components/common/Card/Card';
import { ViewHeader } from '../components/common/ViewHeader/ViewHeader';
import { TimeSeriesChart } from '../components/common/TimeSeriesChart/TimeSeriesChart';
import { resolvePrimaryGpu } from '../lib/gpuResolver';
import { useTranslation } from '../lib/i18n';
import { localizeNumbers } from '../lib/units';
import { formatDateTimeWithYear, reportTickFormat } from '../panel/widgets/frames/framesFormat';
import { REPORT_TICKS } from '../panel/widgets/frames/reportCharts';
import { SessionCaptureBody } from '../panel/widgets/frames/SessionCaptureBody';
import { ProcessDetailView, buildUsageTiles } from '../panel/widgets/monitoring/page/ProcessDetailView';
import { ProcessListSection } from '../panel/widgets/monitoring/page/ProcessListSection';
import { ROW_VALUE_RATE_MIN_WIDTH } from '../panel/widgets/monitoring/page/tabChipValue';
import { formatRate } from '../panel/widgets/monitoring/page/shared';
import { formatMemoryMb } from '../lib/formatMemory';
import { MetricHistorySection } from '../panel/widgets/monitoring/page/MetricHistorySection';
import { resolveSelectedFrame, type FanRoleMap, type HistoryMetric } from '../panel/widgets/monitoring/page/metricHistoryHelpers';
import type { MetricHistorySeries } from '../api/monitoringHistory';
import type { ReportMonitoring } from './payload';
import type { ReportPayload, ReportSpecs } from './payload';
import { appUsageValues, appWindowStats, fillReportAppGaps, appsInWindow, memoryTotalMbOf } from './reportApps';
import { unpackMonitoring } from './historyPack';
import { staticHistory, useReportViewport, type ReportViewport } from './staticHistory';
import { gpuComponentsOf, monitoringViewerTabs } from './viewerTabs';
import framesStyles from '../panel/widgets/frames/FramesPage.module.scss';
import monitoringStyles from '../panel/widgets/monitoring/MonitoringPage.module.scss';
import styles from './ReportViewer.module.scss';

const SUMMARY_KEY = 'summary';
const NEXUS_URL = 'https://hellonexus.com';

/**
 * The standalone report page. The Summary tab reproduces the app's session capture view; the tabs after it
 * are the Monitoring page's own tabs, drawn over the session's span with the FPS overlay on. Everything
 * comes from the embedded payload; nothing here makes a request.
 */
export function ReportViewer({ payload }: { payload: ReportPayload }) {
  const { t } = useTranslation();
  const { specs, prefs } = payload;
  const [activeKey, setActiveKey] = useState<string>(SUMMARY_KEY);

  // The history travels packed; the real components get it unpacked.
  const monitoring = useMemo(() => (payload.monitoring ? unpackMonitoring(payload.monitoring) : null), [payload.monitoring]);
  const monitoringTabs = useMemo(() => monitoringViewerTabs(monitoring), [monitoring]);
  const from = payload.report?.startedUtcMs ?? payload.session.startedUtcMs;
  const to = payload.report?.endedUtcMs ?? payload.session.endedUtcMs;
  // One zoom for every Monitoring tab, as the page keeps one window across its tabs.
  const viewport = useReportViewport([from, to]);

  // The page's own tab icons and labels.
  const tabs = useMemo(() => [
    { key: SUMMARY_KEY, icon: <LayoutDashboard size={14} />, label: t('reportViewer.summary') },
    ...monitoringTabs.map(tab => ({ key: tab.key, icon: tab.icon, label: t(tab.labelKey) })),
  ], [monitoringTabs, t]);
  const activeMetric = monitoringTabs.find(tab => tab.key === activeKey)?.key ?? null;

  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>{t('reportViewer.title')}</h1>
        <div className={styles.brandBlock}>
          <a className={styles.brand} href={NEXUS_URL} target="_blank" rel="noopener">
            <NexusMark size={20} />
            <span>{t('reportViewer.nexusVersion', { version: payload.nexusVersion })}</span>
          </a>
          <span className={styles.exported}>
            {t('reportViewer.exportedAt', { date: formatDateTimeWithYear(payload.exportedUtcMs, prefs.dateFormat, prefs.timeFormat) })}
          </span>
        </div>
      </header>

      {tabs.length > 1 && (
        <ViewHeader title={t('reportViewer.tabsLabel')} tabs={tabs} activeTab={activeMetric ?? SUMMARY_KEY} onTabChange={setActiveKey} />
      )}
      <div className={monitoringStyles.tabContent}>
        {activeMetric && monitoring ? (
          <MonitoringTab key={activeMetric} metric={activeMetric} payload={payload} monitoring={monitoring} viewport={viewport} />
        ) : (
          <SummaryTab payload={payload} specs={specs} />
        )}
      </div>
    </main>
  );
}

/** The app's session capture view: the stats card, the frame rate, then the graph grid; the PC specs close it. */
function SummaryTab({ payload, specs }: { payload: ReportPayload; specs: ReportSpecs | null }) {
  const { report, session, prefs, gameName } = payload;
  return (
    <div className={framesStyles.captureCol}>
      {report ? (
        <SessionCaptureBody
          report={report}
          fullscreen={session.fullscreen}
          capped={session.capped}
          prefs={{ numberFormat: prefs.numberFormat, tempUnit: prefs.tempUnit, dateFormat: prefs.dateFormat, timeFormat: prefs.timeFormat }}
          title={gameName}
        />
      ) : (
        <>
          <Card title={gameName} />
          <FpsOnlyChart payload={payload} />
        </>
      )}
      <SpecsCard specs={specs} payload={payload} />
    </div>
  );
}

const FPS_SERIES_ID = 'fps';
const USAGE_SORT = 'usage' as const;

function MonitoringTab({ metric, payload, monitoring, viewport }: { metric: HistoryMetric; payload: ReportPayload; monitoring: ReportMonitoring; viewport: ReportViewport }) {
  const { t } = useTranslation();
  const { specs } = payload;

  const history = useMemo(() => {
    const series: MetricHistorySeries[] = [...(monitoring.tabs[metric] ?? [])];
    // Both device tabs query every fan; the payload holds them once.
    if (metric === 'cpu' || metric === 'gpu') series.push(...monitoring.fans);
    if (monitoring.fps.length > 0) series.push({ id: FPS_SERIES_ID, kind: 'fps', name: 'FPS', points: monitoring.fps });
    return staticHistory(viewport, series, monitoring.stepSeconds);
  }, [monitoring, metric, viewport]);

  const gpuComponents = useMemo(() => gpuComponentsOf(monitoring.tabs.gpu ?? []), [monitoring.tabs.gpu]);
  const fanRoles = useMemo<FanRoleMap>(
    () => new Map(monitoring.fanRoles.map(f => [f.id, { role: f.role, name: f.name }])),
    [monitoring.fanRoles],
  );
  // The page gap-fills every app window once per response; the file holds the raw points.
  const filledApps = useMemo(
    () => Object.fromEntries(Object.entries(monitoring.apps).map(([k, list]) => [k, list!.map(a => ({ ...a, points: fillReportAppGaps(a.points) }))])) as ReportMonitoring['apps'],
    [monitoring.apps],
  );
  const appsWindow = useMemo(
    () => ({ apps: filledApps[metric] ?? [], loading: false, supported: true, mocked: false, ready: true }),
    [filledApps, metric],
  );

  // A click pins the frame, as on the page; a pin that leaves the viewed window is forgotten, as there.
  const [clickedFrameMs, setClickedFrameMs] = useState<number | null>(null);
  const { selectedFrameMs, isPinned } = resolveSelectedFrame(clickedFrameMs, history.domain);
  if (clickedFrameMs !== null && !isPinned) setClickedFrameMs(null);
  const clearSnapshot = useCallback(() => setClickedFrameMs(null), []);

  const processItems = useMemo(
    () => appsInWindow(appsWindow.apps, history.domain, selectedFrameMs, payload.gameName),
    [appsWindow.apps, history.domain, selectedFrameMs, payload.gameName],
  );
  const [selectedApp, setSelectedApp] = useState<string | null>(null);
  const selectApp = useCallback((name: string) => setSelectedApp(prev => (prev === name ? null : name)), []);
  const memoryTotalMb = useMemo(() => memoryTotalMbOf(specs?.memory), [specs?.memory]);
  const numberFormat = payload.prefs.numberFormat;
  const formatValue = useMemo(() => {
    if (metric === 'memory') return (v: number) => formatMemoryMb(v, numberFormat);
    if (metric === 'storage' || metric === 'network') return (v: number) => formatRate(v, numberFormat);
    return (v: number) => localizeNumbers(`${Math.round(v)}%`, numberFormat);
  }, [metric, numberFormat]);

  // The page's title row names the hardware on CPU, GPU and Memory, and the tab itself on the rest.
  const title = metric === 'cpu' ? (specs?.cpu ?? '')
    : metric === 'gpu' ? (resolvePrimaryGpu(gpuComponents, monitoring.primaryGpu)?.name ?? '')
    : metric === 'memory' ? (specs?.memory ?? '')
    : t(metric === 'storage' ? 'monitoring.tab.storage' : 'monitoring.tab.network');

  const detail = useMemo(() => {
    if (!selectedApp) return null;
    const app = appsWindow.apps.find(a => a.name === selectedApp);
    const stats = app ? appWindowStats(app.points, history.domain) : null;
    return {
      tiles: buildUsageTiles(appUsageValues(filledApps, selectedApp, selectedFrameMs), metric, t, numberFormat),
      chart: stats && stats.points.length >= 2 ? stats : null,
      info: monitoring.appInfo?.[selectedApp] ?? null,
    };
  }, [selectedApp, appsWindow.apps, filledApps, monitoring.appInfo, history.domain, selectedFrameMs, metric, t, numberFormat]);

  return (
    <div className={monitoringStyles.metricLayout}>
      <div className={monitoringStyles.metricMain}>
        {title && (
          <div className={monitoringStyles.tabHeader}>
            <span className={monitoringStyles.tabHeaderName}>{title}</span>
          </div>
        )}
        <MetricHistorySection
          metric={metric}
          gpuComponents={gpuComponents}
          preferredGpuId={monitoring.primaryGpu}
          history={history}
          appsWindow={appsWindow}
          fanRoles={fanRoles}
          selectedFrameMs={selectedFrameMs}
          onGraphClick={setClickedFrameMs}
          selectedAppName={selectedApp}
          memoryTotalMb={memoryTotalMb}
          onEventClick={noop}
          renderEventTooltip={noEventTooltip}
          fpsOverlayEnabled
          fpsSessions={monitoring.fpsSessions}
          sessionWindow
        />
        {processItems.length > 0 && (
          <div className={monitoringStyles.listScroll}>
            <ProcessListSection
              items={processItems}
              formatValue={formatValue}
              rankResetKey={`${metric}:${history.viewportGeneration}`}
              valueMinWidth={metric === 'storage' || metric === 'network' ? ROW_VALUE_RATE_MIN_WIDTH : undefined}
              onSelectProcess={selectApp}
              selectedProcessName={selectedApp}
              showChevron={false}
              fixedSort={USAGE_SORT}
              snapshotAtMs={isPinned ? selectedFrameMs : null}
              onClearSnapshot={clearSnapshot}
            />
          </div>
        )}
      </div>
      {selectedApp && detail && (
        <div className={monitoringStyles.metricDetail}>
          <ProcessDetailView
            name={selectedApp}
            onClose={() => setSelectedApp(null)}
            tiles={detail.tiles}
            chart={detail.chart}
            info={detail.info}
            valueFormat={formatValue}
          />
        </div>
      )}
    </div>
  );
}

const noop = () => {};
const noEventTooltip = () => null;

function SpecsCard({ specs, payload }: { specs: ReportSpecs | null; payload: ReportPayload }) {
  const { t } = useTranslation();
  const { session, prefs } = payload;
  const rows: { label: string; value: string }[] = [];
  if (specs) {
    if (specs.cpu) rows.push({ label: t('devices.specs.row.processor'), value: specs.cpu });
    if (specs.gpus.length > 0) rows.push({ label: t('devices.specs.row.graphicsCard'), value: specs.gpus.join(' + ') });
    if (specs.memory) rows.push({ label: t('devices.specs.row.memory'), value: specs.memory });
    if (specs.motherboard) rows.push({ label: t('devices.specs.row.motherboard'), value: specs.motherboard });
    if (specs.drives.length > 0) rows.push({ label: t('devices.specs.row.storage'), value: specs.drives.join(' + ') });
    if (specs.os) rows.push({ label: t('devices.specs.row.osBuild'), value: specs.os });
  }
  if (session.dispW > 0 && session.dispH > 0) {
    const resolution = localizeNumbers(`${session.dispW}×${session.dispH}`, prefs.numberFormat);
    const hz = session.refreshHz > 0 ? ` @ ${localizeNumbers(`${session.refreshHz}`, prefs.numberFormat)} Hz` : '';
    rows.push({ label: t('devices.specs.row.monitor'), value: `${resolution}${hz}` });
  }
  if (rows.length === 0) return null;
  return (
    <Card title={t('reportViewer.specs.title')}>
      <SystemSpecsPanel rows={rows} />
    </Card>
  );
}

/** A recording with no report: its FPS timeline alone, as the app shows it. */
function FpsOnlyChart({ payload }: { payload: ReportPayload }) {
  const { t } = useTranslation();
  const { session, prefs, fpsPoints } = payload;
  if (!fpsPoints || fpsPoints.length === 0) {
    return <EmptyState compact title={t('frames.timeline.noData')} />;
  }
  return (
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
  );
}
