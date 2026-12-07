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

/** Chart tick labels for a report spanning spanMs: seconds join the label once ticks fall less than a minute apart. */
export function reportTickFormat(spanMs: number, tickCount: number, timeFormat: TimeFormat): (t: number) => string {
  const seconds = tickCount > 1 && spanMs / (tickCount - 1) < 60_000;
  const options: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', hour12: hour12OptionFor(timeFormat) };
  if (seconds) options.second = '2-digit';
  return t => new Date(t).toLocaleTimeString(undefined, options);
}

/** A clock speed in GHz, narrow enough for the chart's axis lane where a four-digit MHz value is cut off; a value between 100 MHz steps keeps a second decimal. */
export function formatClockGhz(mhz: number): string {
  const digits = Math.abs(Math.round(mhz) % 100) === 0 ? 1 : 2;
  return `${(Math.round(mhz / 10) / 100).toFixed(digits)} GHz`;
}
