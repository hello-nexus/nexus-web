import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, HardDrive, Gauge, MemoryStick, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import type { ConnectionState } from '../../../hooks/useServiceStatus';
import { useDiagnosticsHealth } from '../../../hooks/useDiagnosticsHealth';
import { useDiagnosticsResource } from '../../../hooks/useDiagnosticsResource';
import { useDiagnosticsTemperatures } from '../../../hooks/useDiagnosticsTemperatures';
import { useMetricHistory } from '../../../hooks/useMetricHistory';
import {
  downloadDiagnosticsReport,
  downloadSupportBundle,
  fetchDiagnosticsIncidents,
  fetchDiagnosticsMemory,
  fetchDiagnosticsSmart,
  fetchDiagnosticsSystem,
  type DiagnosticsKind,
  type DiagnosticsTemperatureQuery,
} from '../../../api/diagnostics';
import { ViewHeader } from '../../common/ViewHeader/ViewHeader';
import { useToast } from '../../common/Toast/Toast';
import { ServiceRequired } from '../ServiceRequired';
import { StorageSection } from './StorageSection';
import { MemorySection } from './MemorySection';
import { ThermalsTab } from './ThermalsTab';
import { SystemTab } from './SystemTab';
import { SummaryTab } from './SummaryTab';
import { parseWatchlistLink, type ThermalsSelection } from './thermalsHelpers';
import { stashThermalsSelection, takeThermalsSelection } from './thermalsSelectionMemory';
import { onPairPhoneRequest } from '../../../app/pairPhoneRequest';
import { SENSOR_HISTORY_OPTIONS, SENSOR_HISTORY_QUERY } from './sensorHistoryHelpers';
import { fetchSensorAlertHistory } from '../../../api/diagnosticsAlerts';
import { COOLING_HISTORY_SERIES_QUERY, coolingEpisodeHours } from './coolingHistoryHelpers';
import { DEFAULT_INCIDENT_RANGE_HOURS, type IncidentRangeHours } from './incidentTimelineHelpers';
import { type DiagnosticsTab, visibleDiagnosticsTabs } from './diagnosticsHelpers';
import styles from './DiagnosticsView.module.scss';

interface DiagnosticsViewProps {
  serviceOnline: boolean;
  connectionState?: ConnectionState;
  platform: string;
  tab: string | null;
  onTabChange: (tab: string) => void;
  /** Opens the Cooling page; without it the notice link is a plain href. */
  onOpenCooling?: () => void;
  onOpenCoolingFan?: (channelId: string) => void;
  /** Changes on every navigation; see DiagnosticsPage. */
  navKey?: unknown;
}

const INCIDENT_WINDOW_DAYS = 30;

export function DiagnosticsView({ serviceOnline, connectionState, platform, tab: routeTab, onTabChange, onOpenCooling, onOpenCoolingFan, navKey }: DiagnosticsViewProps) {
  const { t } = useTranslation();
  const { push } = useToast();
  // A search result opens the Sensors tab with one watchlist entry: the route tab reads `cooling:<id>`.
  const { tab: urlTab, ruleId: linkedRuleId } = routeTab?.startsWith('cooling:') ? parseWatchlistLink(routeTab) : { tab: routeTab, ruleId: null };

  const allTabs = [
    { key: 'summary', label: t('diagnostics.tab.summary'), icon: <ClipboardList size={14} /> },
    { key: 'cooling', label: t('diagnostics.tab.thermals'), icon: <Gauge size={14} /> },
    { key: 'storage', label: t('diagnostics.kind.storage'), icon: <HardDrive size={14} /> },
    { key: 'memory', label: t('diagnostics.kind.memory'), icon: <MemoryStick size={14} /> },
    { key: 'system', label: t('diagnostics.kind.system'), icon: <ShieldCheck size={14} /> },
  ] as const;

  const visibleKeys = visibleDiagnosticsTabs(platform);
  const tabs = allTabs.filter(tb => visibleKeys.includes(tb.key));

  // GPU and Watchlist are no longer tabs: an old ?tab=gpu or ?tab=sensors deep
  // link lands on Thermals (the 'cooling' route), where both now live.
  // The Settings tab is gone (its switches live on each tab and in Nexus Settings > Monitoring);
  // an old ?tab=settings link lands on Summary.
  const requestedTab = urlTab === 'gpu' || urlTab === 'sensors' ? 'cooling' : urlTab === 'settings' ? 'summary' : urlTab;
  // A tab key can be real but hidden on this platform (e.g. Memory on Linux):
  // that case corrects the route to Summary, unlike a plain unrecognized key
  // (typo'd url), which stays render-only and never writes history.
  const isRecognizedTab = requestedTab !== null && allTabs.some(tb => tb.key === requestedTab);
  const isVisibleTab = requestedTab !== null && tabs.some(tb => tb.key === requestedTab);
  const tab: DiagnosticsTab = isVisibleTab ? requestedTab as DiagnosticsTab : 'summary';

  useEffect(() => {
    if ((isRecognizedTab && !isVisibleTab) || urlTab === 'settings') onTabChange('summary');
    else if (urlTab === 'sensors') onTabChange('cooling');
  }, [isRecognizedTab, isVisibleTab, urlTab, onTabChange]);

  const { health, loading: healthLoading, error: healthError, mocked: healthMocked, refresh: refreshHealth } = useDiagnosticsHealth(serviceOnline);
  // Re-snapshot "now" whenever a fresh poll lands, so the header's relative
  // time stays current without calling Date.now() during render (impure).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { setNow(Date.now()); }, [health]);

  const smart = useDiagnosticsResource(serviceOnline, fetchDiagnosticsSmart);
  const memory = useDiagnosticsResource(serviceOnline, fetchDiagnosticsMemory);
  const system = useDiagnosticsResource(serviceOnline, fetchDiagnosticsSystem);
  const incidents = useDiagnosticsResource(serviceOnline, useCallback(() => fetchDiagnosticsIncidents(INCIDENT_WINDOW_DAYS), []));

  // The charts scrub via their own viewports, independent of any range/day
  // state here - only the one the Thermals tab is showing is active (its
  // live-tail poll runs every second, wasteful to keep running on every other
  // tab or for the hidden chart), but the hook instances live here (not in
  // ThermalsTab) so their viewport/cache survive switching away and back.
  const isThermalsTab = tab === 'cooling';
  const [thermalsSelection, setThermalsSelection] = useState<ThermalsSelection>(takeThermalsSelection);
  // The Pair remote link leaves this page; keep the pick so Back lands on the same sensor. Any other way out starts fresh.
  const thermalsSelectionRef = useRef(thermalsSelection);
  useEffect(() => { thermalsSelectionRef.current = thermalsSelection; }, [thermalsSelection]);
  useEffect(() => onPairPhoneRequest(() => stashThermalsSelection(thermalsSelectionRef.current)), []);
  const sensorHistory = useMetricHistory(serviceOnline && isThermalsTab, isThermalsTab ? SENSOR_HISTORY_QUERY : '', fetchSensorAlertHistory, SENSOR_HISTORY_OPTIONS);
  const allChart = isThermalsTab && thermalsSelection.group === 'thermals';
  const coolingHistory = useMetricHistory(serviceOnline && allChart, allChart ? COOLING_HISTORY_SERIES_QUERY : '');

  // Solely feeds the Cooling chart's sustained-high-temperature bands. The
  // lookback reaches the seek-bar strip's start in coarse steps, so it
  // refetches when the strip grows past a step, not per scrub frame. Fetched regardless of the active
  // tab, like every other resource on this page, so anyMocked/anyLoading and
  // a "refresh all" both stay accurate from the Summary tab too. The memo
  // keeps the query's identity stable, which useDiagnosticsTemperatures's
  // refetch effect requires. The strip's own end stands in for the clock
  // while following, so a stale page clock cannot shorten the lookback.
  const episodeHours = coolingEpisodeHours(coolingHistory.stripDomain[0], Math.max(now, coolingHistory.stripDomain[1]), coolingHistory.retentionDays);
  const episodesQuery = useMemo<DiagnosticsTemperatureQuery>(() => ({ hours: episodeHours }), [episodeHours]);
  const temperatures = useDiagnosticsTemperatures(serviceOnline, episodesQuery);

  // The System tab's incident timeline uses a relative-range / specific-day
  // model, kept here so it persists across tab switches. Range filtering is
  // client-side over the 30-day fetch.
  const [incidentHours, setIncidentHours] = useState<IncidentRangeHours>(DEFAULT_INCIDENT_RANGE_HOURS);
  const [incidentDate, setIncidentDate] = useState<string | null>(null);
  const handleIncidentHoursChange = useCallback((next: IncidentRangeHours) => {
    setIncidentHours(next);
    setIncidentDate(null);
  }, []);

  const anyMocked = healthMocked || smart.mocked || memory.mocked
    || system.mocked || incidents.mocked || temperatures.mocked;
  const anyLoading = healthLoading || smart.loading || memory.loading
    || system.loading || incidents.loading;

  // useDiagnosticsResource returns a new object every render; pulling out
  // `refresh` (stable via the hook's own useCallback) keeps these two
  // callbacks' identities stable too, instead of depending on the whole
  // per-render object.
  const { refresh: refreshSmart } = smart;
  const { refresh: refreshMemory } = memory;
  const { refresh: refreshSystem } = system;
  const { refresh: refreshIncidents } = incidents;
  const { refresh: refreshTemperatures } = temperatures;
  const { retry: retryCoolingHistory } = coolingHistory;

  const handleRefreshAll = useCallback(() => {
    refreshHealth({ force: true });
    refreshSmart({ force: true });
    refreshMemory({ force: true });
    refreshSystem({ force: true });
    refreshIncidents();
    refreshTemperatures();
    retryCoolingHistory();
  }, [refreshHealth, refreshSmart, refreshMemory, refreshSystem, refreshIncidents, refreshTemperatures, retryCoolingHistory]);

  // Clearing the Windows event logs invalidates the health overview and the
  // System section's 30-day counts in addition to Incidents itself (which
  // force-refreshes on its own via its onRefresh prop).
  const handleLogsCleared = useCallback(() => {
    refreshHealth({ force: true });
    refreshSystem({ force: true });
  }, [refreshHealth, refreshSystem]);

  const [downloading, setDownloading] = useState(false);
  const handleDownload = useCallback(async () => {
    setDownloading(true);
    const ok = await downloadSupportBundle();
    setDownloading(false);
    if (!ok) push({ title: t('settings.diagnostics.supportBundleFailed') });
  }, [push, t]);

  const [downloadingReport, setDownloadingReport] = useState(false);
  const handleDownloadReport = useCallback(async () => {
    setDownloadingReport(true);
    const ok = await downloadDiagnosticsReport();
    setDownloadingReport(false);
    if (!ok) push({ title: t('diagnostics.header.downloadReportFailed') });
  }, [push, t]);

  if (!serviceOnline) {
    return (
      <div className={styles.diagnostics}>
        <ViewHeader title={t('diagnostics.title')} tabs={tabs} activeTab={tab} onTabChange={onTabChange} tabsDisabled />
        <ServiceRequired page="diagnostics" state={connectionState} />
      </div>
    );
  }

  const renderTab = () => {
    switch (tab) {
      case 'summary': return (
        <SummaryTab
          health={health} healthLoading={healthLoading} healthError={healthError} refreshHealth={refreshHealth}
          anyMocked={anyMocked} anyLoading={anyLoading} onRefreshAll={handleRefreshAll} now={now}
          onNavigate={(kind: DiagnosticsKind) => onTabChange(kind)}
          downloading={downloading} downloadingReport={downloadingReport}
          onDownload={() => void handleDownload()} onDownloadReport={() => void handleDownloadReport()}
          smartData={smart.data} memoryData={memory.data} systemData={system.data}
        />
      );
      case 'storage': return <StorageSection data={smart.data} loading={smart.loading} error={smart.error} onRefresh={smart.refresh} />;
      case 'memory': return <MemorySection data={memory.data} loading={memory.loading} error={memory.error} onRefresh={memory.refresh} />;
      case 'cooling': return (
        <ThermalsTab
          coolingHistory={coolingHistory}
          sensorHistory={sensorHistory}
          episodes={temperatures.data?.episodes ?? []}
          serviceOnline={serviceOnline}
          onOpenCooling={onOpenCooling}
          onOpenCoolingFan={onOpenCoolingFan}
          selection={thermalsSelection}
          onSelectionChange={setThermalsSelection}
          linkedRuleId={linkedRuleId}
          linkNavKey={navKey}
          onAlertDismissed={() => refreshHealth({ force: true })}
          onGuardTripDismissed={() => {
            refreshHealth({ force: true });
                  }}
        />
      );
      case 'system': return (
        <SystemTab
          platform={platform}
          system={system} incidents={incidents} onLogsCleared={handleLogsCleared}
          incidentHours={incidentHours} incidentDate={incidentDate}
          onIncidentHoursChange={handleIncidentHoursChange} onIncidentDateChange={setIncidentDate}
        />
      );
    }
  };

  return (
    <div className={styles.diagnostics}>
      <ViewHeader title={t('diagnostics.title')} tabs={tabs} activeTab={tab} onTabChange={onTabChange} />
      <div key={tab} data-testid="diagnostics-tab-content" className={`${styles.tabContent} ${tab === 'cooling' ? styles.tabContentFill : ''} pageBody`}>
        {renderTab()}
      </div>
    </div>
  );
}
