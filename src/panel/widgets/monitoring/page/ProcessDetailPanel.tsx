import { useState } from 'react';
import { FolderOpen, XCircle } from 'lucide-react';
import { CollapsibleSection } from '../../../../components/common/CollapsibleSection/CollapsibleSection';
import { ConfirmModal } from '../../../../components/common/ConfirmModal/ConfirmModal';
import { Button } from '../../../../components/common/Button/Button';
import { Badge } from '../../../../components/common/Badge/Badge';
import { InfoList, InfoRow } from '../../../../components/common/InfoList/InfoList';
import { useToastSafe } from '../../../../components/common/Toast/Toast';
import { useTranslation } from '../../../../lib/i18n';
import { useUnitPrefs } from '../../../../hooks/useUiSettings';
import { useMonitoringProcessInfo } from '../../../../hooks/useMonitoringProcessInfo';
import { useProcessDetailUsage } from '../../../../hooks/useProcessDetailUsage';
import { killMonitoringProcess, openMonitoringProcessLocation } from '../../../../api/monitoringProcessActions';
import type { UseMetricHistoryAppsResult } from '../../../../hooks/useMetricHistoryApps';
import type { PrivacySession } from '../../../../api/monitoringPrivacy';
import { PRIVACY_ICONS, formatPrivacyTime, iconKindForCapability } from './privacyHelpers';
import { ProcessDetailView, buildUsageTiles, formatAbsolute } from './ProcessDetailView';
import { resolveTileValue, sessionsForProcess, type ProcessLiveUsage } from './processDetailHelpers';
import type { HistoryMetric } from './metricHistoryHelpers';
import styles from './ProcessDetailPanel.module.scss';

export interface ProcessDetailPanelProps {
  onClose: () => void;
  name: string;
  /** The active tab's own metric - drives which extra split tiles render
   *  (storage read/write, network down/up; see useProcessDetailUsage). */
  metric: HistoryMetric;
  live: ProcessLiveUsage | undefined;
  /** The active tab's already-fetched window-scoped apps response - reused
   *  (no new fetch) for the mini chart. */
  appsWindow: UseMetricHistoryAppsResult | undefined;
  /** The active tab's own value formatter, so the mini chart reads in the
   *  same unit (%, MB/GB, rate) as the row it was opened from. */
  valueFormat: (value: number) => string;
  privacySessions: readonly PrivacySession[];
  privacySupported: boolean;
  /** The hero chart's own selected frame (see resolveSelectedFrame) and
   *  whether the viewport is following live - drives the timeframe label and
   *  the CPU/memory/GPU/VRAM tiles below it (their value at this frame,
   *  falling back to `live` when the per-process window has no point yet). */
  selectedFrameMs: number;
  following: boolean;
  /** The hero chart's own window bounds - the per-process CPU/memory/GPU/
   *  VRAM fetch below (useProcessDetailUsage) reuses this same span so its
   *  window always contains `selectedFrameMs`. */
  historyFrom: number;
  historyTo: number;
}

/**
 * Process-detail panel - an inline column rendered beside the process list
 * (see MonitoringPage) when a ProcessListSection row is selected, not a
 * modal: composes Card (fillHeight) for the chrome instead of a scrim/fixed-
 * position drawer, with no Escape-to-close of its own (the stacked kill
 * ConfirmModal keeps its own independent Escape handling). Every section
 * below the header/actions handles its own unsupported/empty/error state
 * independently, so a partial (or pre-parallel-branch) service still shows a
 * useful panel instead of a blank one.
 */
export function ProcessDetailPanel({
  onClose, name, metric, live, appsWindow, valueFormat, privacySessions, privacySupported,
  selectedFrameMs, following, historyFrom, historyTo,
}: ProcessDetailPanelProps) {
  const { t } = useTranslation();
  const { numberFormat, timeFormat, dateFormat } = useUnitPrefs();
  const toast = useToastSafe();
  const info = useMonitoringProcessInfo(true, name);

  // "Live" only when the viewport tracks the live edge AND nothing is
  // pinned - a plain click on the hero chart (no drag) pins selectedFrameMs
  // to a past instant without ever touching `following` (see
  // TimeSeriesChart's onPointClick vs onRangeSelect), so `following` alone
  // would disagree with what the tiles below actually show. historyTo is the
  // same domain right edge resolveSelectedFrame falls back to when nothing
  // is pinned, so comparing against it detects a pin without a separate prop.
  const isLive = following && selectedFrameMs === historyTo;
  const usage = useProcessDetailUsage(name, historyFrom, historyTo, !isLive, following, metric);

  const [killConfirmOpen, setKillConfirmOpen] = useState(false);
  const [killing, setKilling] = useState(false);
  const [killError, setKillError] = useState<string | null>(null);
  const [openingLocation, setOpeningLocation] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(true);

  const handleKillConfirm = async () => {
    if (killing) return;
    setKilling(true);
    setKillError(null);
    const result = await killMonitoringProcess(name);
    setKilling(false);
    if (result && !result.error) {
      setKillConfirmOpen(false);
      toast.push({ title: t('monitoring.processDetail.kill.success', { name }) });
      onClose();
      return;
    }
    setKillError(result?.msg || t('monitoring.processDetail.kill.failed', { name }));
  };

  const handleOpenLocation = async () => {
    if (openingLocation) return;
    setOpeningLocation(true);
    const result = await openMonitoringProcessLocation(name);
    setOpeningLocation(false);
    if (!result || result.error) {
      toast.push({ title: t('monitoring.processDetail.openLocation.failed') });
    }
  };

  const data = info.data;

  // Each tile shows its metric's value AT the selected frame (the nearest
  // point in that metric's own per-process window fetch), falling back to
  // the live value when the window has no point yet. useProcessDetailUsage
  // fetches nothing while isLive is true, so in that state every tile is
  // exactly the live value - unchanged from before this per-frame lookup
  // existed.
  const pointsOf = (r: UseMetricHistoryAppsResult) => r.apps.find(a => a.name === name)?.points;
  // No push-driven live counterpart exists for the storage and network
  // splits (unlike cpu/memory/gpu/vram, which fall back to `live`) - the
  // fetch itself runs through the live state too (see useProcessDetailUsage),
  // so the nearest point is already fresh.
  const tiles = buildUsageTiles({
    cpu: resolveTileValue(pointsOf(usage.cpu), selectedFrameMs, live?.cpuPercent),
    memory: resolveTileValue(pointsOf(usage.memory), selectedFrameMs, live?.memoryMb),
    gpu: resolveTileValue(pointsOf(usage.gpu), selectedFrameMs, live?.gpuPercent),
    vram: resolveTileValue(pointsOf(usage.vram), selectedFrameMs, live?.vramMb),
    storageRead: resolveTileValue(pointsOf(usage.storageRead), selectedFrameMs, undefined),
    storageWrite: resolveTileValue(pointsOf(usage.storageWrite), selectedFrameMs, undefined),
    netDown: resolveTileValue(pointsOf(usage.netDown), selectedFrameMs, undefined),
    netUp: resolveTileValue(pointsOf(usage.netUp), selectedFrameMs, undefined),
  }, metric, t, numberFormat);

  const chartUnsupported = !(appsWindow?.supported ?? false);
  // False right after mount or a metric switch, before the window's first
  // fetch resolves (see useMetricHistoryApps's own `ready` contract) - kept
  // apart from chartUnsupported so that in-flight gap reads as "no data yet"
  // rather than flashing the unsupported/update-the-service copy.
  const chartReady = appsWindow?.ready ?? false;
  const chartSeries = appsWindow?.apps.find(a => a.name === name) ?? null;
  const chart = !chartUnsupported && chartReady && chartSeries && chartSeries.points.length >= 2
    ? { points: chartSeries.points, avg: chartSeries.avg, max: chartSeries.max }
    : null;

  const sessions = sessionsForProcess(privacySessions, name);
  const showPrivacy = privacySupported && sessions.length > 0;

  const infoNote = !info.supported ? t('monitoring.processDetail.info.unsupported')
    : info.error && !data ? t('monitoring.processDetail.info.error')
    : !data ? t('monitoring.processDetail.info.loading')
    : undefined;

  return (
    <>
      <ProcessDetailView
        name={name}
        onClose={onClose}
        tiles={tiles}
        tilesNote={t('monitoring.processDetail.live.unavailable')}
        chart={chart}
        chartNote={chartUnsupported ? t('monitoring.processDetail.chart.unsupported') : t('monitoring.processDetail.chart.noData')}
        info={info.supported ? data : null}
        infoNote={infoNote}
        valueFormat={valueFormat}
        actions={(
          <>
            <Button tone="danger" size="sm" icon={<XCircle size={14} aria-hidden />} onClick={() => setKillConfirmOpen(true)}>
              {t('monitoring.processDetail.actions.kill')}
            </Button>
            <Button
              tone="neutral"
              size="sm"
              icon={<FolderOpen size={14} aria-hidden />}
              loading={openingLocation}
              onClick={() => void handleOpenLocation()}
            >
              {t('monitoring.processDetail.actions.openLocation')}
            </Button>
          </>
        )}
        timeframe={isLive
          ? <Badge label={t('monitoring.history.live')} color="var(--good)" />
          : <span>{t('monitoring.processDetail.timeframe.asOf', { time: formatAbsolute(selectedFrameMs, dateFormat, timeFormat) })}</span>}
        extraSections={showPrivacy && (
          <CollapsibleSection title={t('monitoring.processDetail.privacy.title')} open={privacyOpen} onToggle={() => setPrivacyOpen(v => !v)}>
            <InfoList>
              {sessions.map((s, i) => {
                const Icon = PRIVACY_ICONS[iconKindForCapability(s.capability)];
                const timeText = s.end === null
                  ? t('monitoring.privacy.since', { time: formatPrivacyTime(s.start, timeFormat) })
                  : t('monitoring.privacy.until', { time: formatPrivacyTime(s.end, timeFormat) });
                return (
                  <InfoRow
                    key={i}
                    label={(
                      <span className={styles.privacyLabel}>
                        <Icon size={14} aria-hidden />
                        {t(`monitoring.privacy.capability.${s.capability}`)}
                      </span>
                    )}
                    value={timeText}
                  />
                );
              })}
            </InfoList>
          </CollapsibleSection>
        )}
      />

      <ConfirmModal
        open={killConfirmOpen}
        title={t('monitoring.processDetail.kill.confirmTitle', { name })}
        message={t('monitoring.processDetail.kill.confirmMessage', { name })}
        confirmLabel={t('monitoring.processDetail.kill.confirmButton')}
        confirmDisabled={killing}
        onConfirm={() => void handleKillConfirm()}
        onCancel={() => { setKillConfirmOpen(false); setKillError(null); }}
      >
        {killError && <p className={styles.killError} role="alert">{killError}</p>}
      </ConfirmModal>
    </>
  );
}
