import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import { ExternalLink, Gamepad2, Info, OctagonAlert, ShieldOff, Trash2, TriangleAlert } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { SectionHeader } from '../../common/SectionHeader/SectionHeader';
import { Button } from '../../common/Button/Button';
import { Badge } from '../../common/Badge/Badge';
import { ChipGroup, type ChipOption } from '../../common/ChipGroup/ChipGroup';
import { DatePicker } from '../../common/DatePicker/DatePicker';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { useToast } from '../../common/Toast/Toast';
import { EventTimeline, eventTimelineClusterKey } from '../../common/EventTimeline/EventTimeline';
import { formatTooltipTimestamp } from '../../common/TimeSeriesChart/timeSeriesChartUtils';
import {
  clearDiagnosticsEventLogs,
  openDiagnosticsEventViewer,
  type DiagnosticsIncident,
  type DiagnosticsIncidentSeverity,
  type DiagnosticsIncidentsResponse,
} from '../../../api/diagnostics';
import { isAssistMode } from '../../../api/assistTransport';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { NotAvailableNote, SectionLoadError } from './DiagnosticsSectionStates';
import { incidentAppFaultLine, incidentSeverityColor, incidentSourceLabelKey, relativeTimeLabel, resolveSectionState } from './diagnosticsHelpers';
import {
  INCIDENT_RANGE_OPTIONS,
  filterIncidentsToDomain,
  incidentEvents,
  incidentGroupLabelKey,
  incidentLanes,
  incidentTimelineDomain,
  incidentXTickFormat,
  type IncidentRangeHours,
  type IncidentTimelineEvent,
  type IncidentTimelineQuery,
} from './incidentTimelineHelpers';
import { minSelectableTemperatureDate, temperatureRangeLabelKey, todayIso } from './temperatureHelpers';
import styles from './DiagnosticsView.module.scss';

interface IncidentsSectionProps {
  data: DiagnosticsIncidentsResponse | null;
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
  /** Called after a successful log clear, in addition to this section's own
   *  onRefresh - the health overview and System section's counts also read
   *  from data the clear just invalidated. */
  onLogsCleared: () => void;
  hours: IncidentRangeHours;
  date: string | null;
  onHoursChange: (hours: IncidentRangeHours) => void;
  onDateChange: (date: string) => void;
  /** Open Event Viewer / Clear Windows event logs are Windows-only actions. */
  platform: string;
}

const SEVERITY_ICON: Record<DiagnosticsIncidentSeverity, ComponentType<{ size?: number }>> = {
  critical: OctagonAlert,
  warning: TriangleAlert,
  info: Info,
};

interface SelectedCluster {
  key: string;
  laneId: string;
  incidents: DiagnosticsIncident[];
}

/**
 * System tab incidents shown as a swimlane timeline: one lane per incident
 * category (all categories always, empty tracks included), a dot at each
 * event's exact time colored by severity, over the full selected 24h/3d/7d/14d
 * range or day - the axis never squishes to the data. The range picker sits to
 * the right of the title (matching the Cooling temperature chart). Under the
 * graph: the log actions, then the clicked dot's incident detail list. The
 * 30-day counters and Device problems sit below this section (see SystemTab).
 */
export function IncidentsSection({
  data, loading, error, onRefresh, onLogsCleared, hours, date, onHoursChange, onDateChange, platform,
}: IncidentsSectionProps) {
  const { t, language } = useTranslation();
  const { timeFormat, dateFormat } = useUnitPrefs();
  const { push } = useToast();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { setNow(Date.now()); }, [data]);

  const state = resolveSectionState({
    hasData: data !== null,
    loading,
    error,
    supported: data?.supported ?? false,
    isEmpty: (data?.incidents.length ?? 0) === 0,
  });

  const isDateMode = date !== null;
  const query = useMemo<IncidentTimelineQuery>(() => (date !== null ? { date } : { hours }), [date, hours]);
  const domain = useMemo(() => incidentTimelineDomain(query, now), [query, now]);
  const filtered = useMemo(() => (data ? filterIncidentsToDomain(data.incidents, domain) : []), [data, domain]);
  // Fixed lane set (every category), so the timeline height/order stay stable
  // and an empty category still shows an empty track.
  const lanes = useMemo(() => incidentLanes(t), [t]);
  const events = useMemo(() => incidentEvents(filtered), [filtered]);

  // The dot whose detail list is open. Cleared during render (not an effect)
  // when the data or range changes so a stale cluster never lingers.
  const [selected, setSelected] = useState<SelectedCluster | null>(null);
  const [resetKey, setResetKey] = useState({ data, hours, date });
  if (resetKey.data !== data || resetKey.hours !== hours || resetKey.date !== date) {
    setResetKey({ data, hours, date });
    setSelected(null);
  }

  const today = todayIso();
  const windowDays = data?.windowDays ?? 30;
  const minDate = minSelectableTemperatureDate(today, windowDays);
  const rangeOptions: ChipOption[] = INCIDENT_RANGE_OPTIONS.map(h => ({ key: String(h), label: t(temperatureRangeLabelKey(h)) }));

  const [openingViewer, setOpeningViewer] = useState(false);
  const handleOpenEventViewer = useCallback(async () => {
    setOpeningViewer(true);
    const result = await openDiagnosticsEventViewer();
    setOpeningViewer(false);
    if (!result?.opened) push({ title: t('diagnostics.incidents.openEventViewerFailed') });
  }, [push, t]);

  const [clearLogsConfirmOpen, setClearLogsConfirmOpen] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);
  const handleClearLogs = useCallback(async () => {
    setClearLogsConfirmOpen(false);
    setClearingLogs(true);
    const result = await clearDiagnosticsEventLogs();
    setClearingLogs(false);
    if (!result) {
      push({ title: t('diagnostics.incidents.clearLogsFailed') });
      return;
    }
    // A completed request can still leave `cleared: false` (one log failed)
    // while having wiped the other, so every affected section resyncs
    // regardless of the outcome.
    onRefresh();
    onLogsCleared();
    if (result.cleared) {
      push({ title: t('diagnostics.incidents.clearLogsSuccess') });
    } else {
      const detail = [result.systemError, result.applicationError].filter(Boolean).join('; ');
      push({
        title: detail
          ? t('diagnostics.incidents.clearLogsFailedDetail', { detail })
          : t('diagnostics.incidents.clearLogsFailed'),
      });
    }
  }, [onLogsCleared, onRefresh, push, t]);

  if (__ASSIST_DASHBOARD__ && isAssistMode()) {
    return (
      <section className={styles.section}>
        <div className={styles.sectionHeaderRow}>
          <SectionHeader>{t('diagnostics.incidents.title')}</SectionHeader>
        </div>
        <EmptyState
          compact
          icon={<ShieldOff size={22} />}
          title={t('assist.dashboard.notSharedInRemoteSession')}
        />
      </section>
    );
  }

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeaderRow}>
        <SectionHeader>{t('diagnostics.incidents.title')}</SectionHeader>
        <div className={styles.temperatureControls}>
          <ChipGroup
            options={rangeOptions}
            activeKey={isDateMode ? '' : String(hours)}
            onChange={key => onHoursChange(Number(key) as IncidentRangeHours)}
            ariaLabel={t('diagnostics.incidents.rangeAriaLabel')}
          />
          <div className={`${styles.temperatureDayPicker}${isDateMode ? '' : ` ${styles.temperatureDayPickerInactive}`}`}>
            <DatePicker
              value={date ?? today}
              max={today}
              min={minDate}
              onChange={onDateChange}
              ariaLabel={t('diagnostics.incidents.dayPickerAriaLabel')}
            />
          </div>
        </div>
      </div>

      {state === 'error' && <SectionLoadError onRetry={() => onRefresh()} loading={loading} />}
      {state === 'notSupported' && <NotAvailableNote />}
      {data?.supported && (state === 'content' || state === 'empty') && (
        <>
          <EventTimeline
            lanes={lanes}
            events={events}
            domain={domain}
            xTickFormat={incidentXTickFormat(query, timeFormat, dateFormat)}
            ariaLabel={t('diagnostics.incidents.title')}
            selectedKey={selected?.key ?? null}
            onSelect={cluster => {
              const key = eventTimelineClusterKey(cluster);
              setSelected(prev => (prev?.key === key
                ? null
                : { key, laneId: cluster.laneId, incidents: cluster.events.map(e => e.incident) }));
            }}
            renderTooltip={cluster => (
              <IncidentClusterTooltip laneId={cluster.laneId} events={cluster.events} nowMs={now} language={language} />
            )}
          />

          {platform === 'windows' && !isAssistMode() && (
            <div className={styles.incidentsActions}>
              <Button
                tone="ghost" size="sm" icon={<ExternalLink size={13} />} loading={openingViewer}
                onClick={() => void handleOpenEventViewer()}
              >
                {t('diagnostics.incidents.openEventViewer')}
              </Button>
              <Button
                tone="danger" size="sm" icon={<Trash2 size={13} />} loading={clearingLogs}
                onClick={() => setClearLogsConfirmOpen(true)}
              >
                {t('diagnostics.incidents.clearLogs')}
              </Button>
            </div>
          )}

          {selected && (
            <div className={styles.selectedDetail}>
              <div className={styles.selectedDetailHeader}>{t(incidentGroupLabelKey(selected.laneId))}</div>
              {selected.incidents.map(incident => (
                <IncidentDetailRow key={incident.id} incident={incident} now={now} />
              ))}
            </div>
          )}
        </>
      )}

      <ConfirmModal
        open={clearLogsConfirmOpen}
        title={t('diagnostics.incidents.clearLogsConfirmTitle')}
        message={t('diagnostics.incidents.clearLogsConfirmMessage')}
        bullets={[t('diagnostics.incidents.clearLogsBullet1'), t('diagnostics.incidents.clearLogsBullet2')]}
        note={t('diagnostics.incidents.clearLogsNote')}
        // eslint-disable-next-line i18next/no-literal-string -- note tone enum value
        noteTone="warning"
        confirmLabel={t('diagnostics.incidents.clearLogs')}
        onConfirm={() => void handleClearLogs()}
        onCancel={() => setClearLogsConfirmOpen(false)}
      />
    </section>
  );
}

function IncidentClusterTooltip({ laneId, events, nowMs, language }: {
  laneId: string;
  events: IncidentTimelineEvent[];
  nowMs: number;
  language: string;
}) {
  const { t } = useTranslation();
  const { timeFormat, dateFormat } = useUnitPrefs();
  const MAX_ROWS = 6;
  const shown = events.slice(0, MAX_ROWS);
  const extra = events.length - shown.length;
  return (
    <div className={styles.incidentTooltip}>
      <div className={styles.incidentTooltipHeader}>{t(incidentGroupLabelKey(laneId))}</div>
      {shown.map(ev => {
        const Icon = SEVERITY_ICON[ev.incident.severity];
        return (
          <div key={ev.id} className={styles.incidentTooltipRow}>
            <span className={styles.incidentIcon} style={{ color: incidentSeverityColor(ev.incident.severity) }}>
              <Icon size={13} aria-hidden />
            </span>
            <span className={styles.incidentTooltipTitle}>{ev.incident.title}</span>
            <span className={styles.incidentTooltipTime}>{formatTooltipTimestamp(ev.t, nowMs, timeFormat, dateFormat, language)}</span>
          </div>
        );
      })}
      {extra > 0 && (
        <div className={styles.incidentTooltipMore}>{t('diagnostics.incidents.moreCount', { n: String(extra) })}</div>
      )}
    </div>
  );
}

/** Full detail for one incident, shown in the under-graph list when its dot is
 *  clicked - severity + title + time, then the server detail, the faulting app,
 *  and repeat/first-seen. */
function IncidentDetailRow({ incident, now }: { incident: DiagnosticsIncident; now: number }) {
  const { t } = useTranslation();
  const Icon = SEVERITY_ICON[incident.severity];
  const appFaultLine = incident.app ? incidentAppFaultLine(incident.app) : null;
  return (
    <div className={styles.incidentDetailItem}>
      <div className={styles.incidentDetailHead}>
        <span className={styles.incidentIcon} style={{ color: incidentSeverityColor(incident.severity) }}>
          <Icon size={15} aria-hidden />
        </span>
        <Badge label={t(incidentSourceLabelKey(incident.source))} color="var(--text-dim)" />
        <span className={styles.incidentDetailTitle}>{incident.title}</span>
        {incident.app?.isGame && (
          <Badge label={t('diagnostics.incidents.game')} color="var(--accent)" icon={<Gamepad2 size={11} />} />
        )}
        {incident.repeatCount > 1 && (
          <Badge label={t('diagnostics.incidents.repeatCount', { n: String(incident.repeatCount) })} color="var(--text-dim)" />
        )}
        <span className={styles.incidentDetailTime}>{relativeTimeLabel(incident.timeUtc, now, t)}</span>
      </div>
      {incident.detail && <div className={styles.incidentDetailLine}>{incident.detail}</div>}
      {incident.app && <div className={styles.incidentDetailLine}>{`${incident.app.name} - ${incident.app.path}`}</div>}
      {appFaultLine && <div className={styles.incidentDetailLine}>{appFaultLine}</div>}
      {incident.repeatCount > 1 && incident.firstUtc && (
        <div className={styles.incidentDetailLine}>
          {t('diagnostics.incidents.firstSeen', { time: relativeTimeLabel(incident.firstUtc, now, t) })}
        </div>
      )}
    </div>
  );
}
