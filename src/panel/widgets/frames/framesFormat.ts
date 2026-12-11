import { formatDate, formatDateTime, hour12OptionFor, type DateFormat, type TimeFormat } from '../../../lib/units';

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

/** A moment with its year, for a stamp such as when a report was exported. */
export function formatDateTimeWithYear(unixMs: number, dateFormat: DateFormat, timeFormat: TimeFormat): string {
  return formatDateTime(new Date(unixMs), dateFormat, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: hour12OptionFor(timeFormat),
  }, { variant: 'year' });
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
  const tens = Math.round(mhz / 10);
  return `${(tens / 100).toFixed(tens % 10 === 0 ? 1 : 2)} GHz`;
}

/** A frame time in ms: whole milliseconds from 10 up so a hitch like "1000 ms" stays narrow, one decimal below. */
export function formatFrametimeMs(ms: number): string {
  return `${ms >= 10 ? Math.round(ms) : ms.toFixed(1)} ms`;
}
