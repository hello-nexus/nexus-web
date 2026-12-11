import { useState, type ReactNode } from 'react';
import { Check, Copy, Cpu, Gpu, HardDrive, Layers, MemoryStick, Network, X } from 'lucide-react';
import { Card } from '../../../../components/common/Card/Card';
import { CollapsibleSection } from '../../../../components/common/CollapsibleSection/CollapsibleSection';
import { Badge } from '../../../../components/common/Badge/Badge';
import { InfoList, InfoRow } from '../../../../components/common/InfoList/InfoList';
import { SystemSpecsPanel, type SystemSpecRow } from '../../../../components/common/SystemSpecsPanel/SystemSpecsPanel';
import { HoverTooltip } from '../../../../components/common/HoverTooltip/HoverTooltip';
import { useTranslation } from '../../../../lib/i18n';
import { pluralKey } from '../../../../lib/pluralKey';
import { useUnitPrefs } from '../../../../hooks/useUiSettings';
import { formatMemoryMb } from '../../../../lib/formatMemory';
import { formatDateTime, hour12OptionFor, localizeNumbers, type DateFormat, type NumberFormat, type TimeFormat } from '../../../../lib/units';
import { relativeTimeLabel } from '../../../../components/views/DiagnosticsView/diagnosticsHelpers';
import type { AppWindowPoint } from '../../../../api/monitoringHistoryApps';
import type { ProcessInfoResponse } from '../../../../api/monitoringProcessInfo';
import { ProcessIcon } from './ProcessIcon';
import { ProcessMiniChart } from './ProcessMiniChart';
import { truncateMiddle } from './processDetailHelpers';
import { formatRate } from './shared';
import type { HistoryMetric } from './metricHistoryHelpers';
import styles from './ProcessDetailPanel.module.scss';

const PATH_TRUNCATE_CHARS = 46;

export function formatAbsolute(ms: number, dateFormat: DateFormat, timeFormat: TimeFormat): string {
  return formatDateTime(new Date(ms), dateFormat, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    hour12: hour12OptionFor(timeFormat),
  }, { variant: 'year' });
}

function CopyableValue({ value, fieldLabel, mono, truncate }: { value: string; fieldLabel: string; mono?: boolean; truncate?: boolean }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Browsers without async clipboard support fall back to a no-op - same
      // acceptance as SystemSpecsPanel's own copy toolbar.
    }
  };

  // fieldLabel (the row's own already-translated label, e.g. "Path" /
  // "SHA-256") disambiguates the button when more than one copy affordance
  // is visible at once - a bare "Copy" on every button reads identically to
  // a screen reader or voice-control user.
  const display = truncate ? truncateMiddle(value, PATH_TRUNCATE_CHARS) : value;
  return (
    <span className={styles.copyableValue}>
      <HoverTooltip body={value}><span className={mono ? styles.mono : undefined}>{display}</span></HoverTooltip>
      <button
        type="button"
        className={styles.copyBtn}
        onClick={() => void onCopy()}
        aria-label={`${copied ? t('monitoring.processDetail.copied') : t('monitoring.processDetail.copy')} ${fieldLabel}`}
      >
        {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
      </button>
    </span>
  );
}

/** Each usage figure the tiles can show; a missing one gets no tile. */
export interface ProcessUsageValues {
  cpu?: number;
  memory?: number;
  gpu?: number;
  vram?: number;
  storageRead?: number;
  storageWrite?: number;
  netDown?: number;
  netUp?: number;
  /** Combined rates, for a source that has no read/write or down/up split. */
  storage?: number;
  network?: number;
}

export function buildUsageTiles(v: ProcessUsageValues, metric: HistoryMetric, t: (key: string) => string, numberFormat: NumberFormat): SystemSpecRow[] {
  const tiles: SystemSpecRow[] = [];
  const pct = (x: number) => localizeNumbers(`${Math.round(x)}%`, numberFormat);
  if (v.cpu !== undefined) tiles.push({ icon: <Cpu size={16} />, label: t('monitoring.processDetail.live.cpu'), value: pct(v.cpu) });
  if (v.memory !== undefined) tiles.push({ icon: <MemoryStick size={16} />, label: t('monitoring.processDetail.live.memory'), value: formatMemoryMb(v.memory, numberFormat) });
  if (v.gpu !== undefined) tiles.push({ icon: <Gpu size={16} />, label: t('monitoring.processDetail.live.gpu'), value: pct(v.gpu) });
  if (v.vram !== undefined) tiles.push({ icon: <Layers size={16} />, label: t('monitoring.processDetail.live.vram'), value: formatMemoryMb(v.vram, numberFormat) });
  if (metric === 'storage') {
    if (v.storage !== undefined) tiles.push({ icon: <HardDrive size={16} />, label: t('monitoring.tab.storage'), value: formatRate(v.storage, numberFormat) });
    if (v.storageRead !== undefined) tiles.push({ icon: <HardDrive size={16} />, label: t('monitoring.history.read'), value: formatRate(v.storageRead, numberFormat) });
    if (v.storageWrite !== undefined) tiles.push({ icon: <HardDrive size={16} />, label: t('monitoring.history.write'), value: formatRate(v.storageWrite, numberFormat) });
  }
  if (metric === 'network') {
    if (v.network !== undefined) tiles.push({ icon: <Network size={16} />, label: t('monitoring.tab.network'), value: formatRate(v.network, numberFormat) });
    if (v.netDown !== undefined) tiles.push({ icon: <Network size={16} />, label: t('monitoring.history.download'), value: formatRate(v.netDown, numberFormat) });
    if (v.netUp !== undefined) tiles.push({ icon: <Network size={16} />, label: t('monitoring.history.upload'), value: formatRate(v.netUp, numberFormat) });
  }
  return tiles;
}

export interface ProcessDetailViewProps {
  name: string;
  onClose: () => void;
  tiles: SystemSpecRow[];
  /** Shown in place of the tiles when there are none; omit for no note. */
  tilesNote?: string;
  chart: { points: readonly AppWindowPoint[]; avg: number; max: number } | null;
  /** Shown in place of the chart when there is none; omit for no note. */
  chartNote?: string;
  info: Partial<ProcessInfoResponse> | null;
  /** Shown in the Info section when there is no info to list; omit to drop the section instead. */
  infoNote?: string;
  /** The End task / Open file location row; omitted where the page has no service. */
  actions?: ReactNode;
  /** The live badge or "as of" line above the tiles. */
  timeframe?: ReactNode;
  /** Sections after Info (privacy). */
  extraSections?: ReactNode;
  valueFormat: (value: number) => string;
}

/** The process detail card's layout: data in, nothing fetched, so the exported report renders it from its payload. */
export function ProcessDetailView({
  name, onClose, tiles, tilesNote, chart, chartNote, info, infoNote, actions, timeframe, extraSections, valueFormat,
}: ProcessDetailViewProps) {
  const { t, language } = useTranslation();
  const { timeFormat, dateFormat } = useUnitPrefs();
  const [infoOpen, setInfoOpen] = useState(true);
  // Snapshot at mount rather than reading Date.now() during render (matches
  // TimeSeriesChart's own nowMs snapshot) - the relative-time labels below
  // only need a stable "now", not a live clock.
  const [nowMs] = useState(() => Date.now());

  const data = info;
  const instanceCount = data?.instanceCount;
  const displayName = (data?.description?.trim()) || name;
  const relativeAndAbsolute = (ms: number) => `${relativeTimeLabel(new Date(ms).toISOString(), nowMs, t)} - ${formatAbsolute(ms, dateFormat, timeFormat)}`;

  const headerMeta = (instanceCount !== undefined || data?.publisher) ? (
    <span className={styles.headerMeta}>
      {instanceCount !== undefined && t(pluralKey('monitoring.processDetail.instances', language, instanceCount), { count: instanceCount })}
      {instanceCount !== undefined && data?.publisher && ' - '}
      {data?.publisher}
    </span>
  ) : undefined;

  const infoRows = data ? (
    <InfoList>
      {data.version && <InfoRow label={t('monitoring.processDetail.info.version')} value={data.version} />}
      {data.description && <InfoRow label={t('monitoring.processDetail.info.description')} value={data.description} />}
      {data.publisher && (
        <InfoRow
          label={t('monitoring.processDetail.info.publisher')}
          value={(
            <span className={styles.publisherValue}>
              {data.publisher}
              {data.signed === false && <Badge label={t('monitoring.processDetail.info.unsigned')} color="var(--warn)" />}
            </span>
          )}
        />
      )}
      {data.path && (
        <InfoRow
          label={t('monitoring.processDetail.info.path')}
          value={<CopyableValue value={data.path} fieldLabel={t('monitoring.processDetail.info.path')} truncate />}
        />
      )}
      {data.sha256 && (
        <InfoRow
          label={t('monitoring.processDetail.info.sha256')}
          value={<CopyableValue value={data.sha256} fieldLabel={t('monitoring.processDetail.info.sha256')} mono />}
        />
      )}
      {data.createdAtMs !== undefined && (
        <InfoRow label={t('monitoring.processDetail.info.created')} value={formatAbsolute(data.createdAtMs, dateFormat, timeFormat)} />
      )}
      {data.modifiedAtMs !== undefined && (
        <InfoRow label={t('monitoring.processDetail.info.modified')} value={formatAbsolute(data.modifiedAtMs, dateFormat, timeFormat)} />
      )}
      {data.startedAtMs !== undefined && (
        <InfoRow label={t('monitoring.processDetail.info.started')} value={relativeAndAbsolute(data.startedAtMs)} />
      )}
      {data.firstSeenMs !== undefined && (
        <InfoRow label={t('monitoring.processDetail.info.firstSeen')} value={relativeAndAbsolute(data.firstSeenMs)} />
      )}
    </InfoList>
  ) : null;
  const hasInfoRows = !!data && !!(data.version || data.description || data.publisher || data.path || data.sha256
    || data.createdAtMs !== undefined || data.modifiedAtMs !== undefined || data.startedAtMs !== undefined || data.firstSeenMs !== undefined);

  return (
    <Card
      icon={<ProcessIcon name={name} />}
      title={displayName}
      subtitle={headerMeta}
      actions={(
        <button type="button" className={styles.closeBtn} onClick={onClose} aria-label={t('app.window.close')}>
          <X size={18} />
        </button>
      )}
      fillHeight
      role="region"
      ariaLabel={t('monitoring.processDetail.ariaLabel', { name })}
    >
      {actions && <div className={styles.actionsRow}>{actions}</div>}

      {timeframe && <div className={styles.timeframeRow}>{timeframe}</div>}

      {tiles.length > 0 ? (
        <div className={styles.liveGrid}>
          <SystemSpecsPanel variant="tiles" rows={tiles} iconInline />
        </div>
      ) : tilesNote ? (
        <p className={styles.sectionNote}>{tilesNote}</p>
      ) : null}

      {(chart || chartNote) && (
        <div className={styles.chartSection}>
          {chart ? (
            <>
              <ProcessMiniChart points={chart.points} />
              <div className={styles.chartMeta}>
                {t('monitoring.history.avg')} {valueFormat(chart.avg)} - {t('monitoring.history.max')} {valueFormat(chart.max)}
              </div>
            </>
          ) : (
            <p className={styles.sectionNote}>{chartNote}</p>
          )}
        </div>
      )}

      {(hasInfoRows || infoNote) && (
        <CollapsibleSection title={t('monitoring.processDetail.info.title')} open={infoOpen} onToggle={() => setInfoOpen(v => !v)}>
          {hasInfoRows ? infoRows : <p className={styles.sectionNote}>{infoNote}</p>}
        </CollapsibleSection>
      )}

      {extraSections}
    </Card>
  );
}
