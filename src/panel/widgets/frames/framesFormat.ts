import { formatDate, hour12OptionFor, type DateFormat, type TimeFormat } from '../../../lib/units';

export function formatDurationMinutes(focusedSec: number): string {
  const minutes = Math.round(focusedSec / 60);
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatSessionDate(unixMs: number, dateFormat: DateFormat, timeFormat: TimeFormat): string {
  const d = new Date(unixMs);
  const datePart = formatDate(d, dateFormat, { variant: 'short', system: { month: 'short', day: 'numeric' } });
  const timePart = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: hour12OptionFor(timeFormat) });
  return `${datePart}, ${timePart}`;
}
