import { formatDuration } from '../../../../lib/formatDuration';
import { MONITORING_EVENT_KINDS, type MonitoringEventKind, type TimelineEvent } from '../../../../api/monitoringEvents';
import { hour12OptionFor, type TimeFormat } from '../../../../lib/units';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Translated name for an event kind, shared by the chart tooltip, the events
 *  modal, and the per-kind settings rows so the three cannot drift. */
export function eventKindLabel(t: Translate, kind: MonitoringEventKind): string {
  // A kind from a newer service has no translation; show the generic label
  // like the chart does for its icon.
  return t(`monitoring.events.kind.${MONITORING_EVENT_KINDS.includes(kind) ? kind : 'custom'}`);
}

/** Clock time for an event marker. Always carries seconds: an event is a
 *  specific instant, finer than the x-axis ticks it sits above. */
export function formatEventTime(t: number, timeFormat: TimeFormat): string {
  const hour12 = hour12OptionFor(timeFormat);
  let format = eventTimeFormats.get(hour12);
  if (!format) {
    format = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12 });
    eventTimeFormats.set(hour12, format);
  }
  return format.format(t);
}

// Building an Intl formatter is the costly part; one per hour-cycle choice.
const eventTimeFormats = new Map<boolean | undefined, Intl.DateTimeFormat>();

/** "in use for 3m 12s" for a finished privacy session, "in use now" while the
 *  capability is still held (endT null). */
export function formatPrivacyDuration(t: Translate, startT: number, endT: number | null): string {
  if (endT === null) return t('monitoring.events.inUseNow');
  return t('monitoring.events.inUseFor', { duration: formatDuration(Math.max(0, endT - startT)) });
}

/** Tooltip body for a marker: what happened, to what, and when. */
export function eventTooltipText(t: Translate, event: TimelineEvent, timeFormat: TimeFormat): string {
  const when = formatEventTime(event.t, timeFormat);
  const kind = eventKindLabel(t, event.kind);
  if (event.kind.startsWith('privacy-')) {
    return `${kind} - ${event.label} - ${formatPrivacyDuration(t, event.t, event.endT)} - ${when}`;
  }
  return `${kind} - ${event.label} - ${when}`;
}
