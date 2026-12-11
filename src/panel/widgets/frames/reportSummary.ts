import { localizeNumbers, type DateFormat, type NumberFormat, type TempUnit, type TimeFormat } from '../../../lib/units';
import { formatDurationMinutes, formatSessionDate } from './framesFormat';
import { formatTemp } from './reportCharts';

export interface CaptureStatsInput {
  startedUtcMs: number;
  durationSec: number;
  avgFps: number | null;
  low1Fps: number | null;
  maxCpuTemp: number | null;
  maxGpuTemp: number | null;
  fullscreen: boolean;
  capped: boolean;
}

export interface CaptureStat {
  key: string;
  label: string;
  value: string;
}

/**
 * The stats block of a session capture: the app's Session Captures and the exported report render the
 * same rows. A reading the capture did not record has no row.
 */
export function captureStats(
  input: CaptureStatsInput,
  t: (key: string) => string,
  prefs: { numberFormat: NumberFormat; tempUnit: TempUnit; dateFormat: DateFormat; timeFormat: TimeFormat },
): CaptureStat[] {
  const { numberFormat, tempUnit, dateFormat, timeFormat } = prefs;
  const rows: CaptureStat[] = [
    { key: 'started', label: t('frames.reports.stat.started'), value: formatSessionDate(input.startedUtcMs, dateFormat, timeFormat) },
    { key: 'duration', label: t('frames.reports.stat.duration'), value: formatDurationMinutes(input.durationSec) },
  ];
  if (input.avgFps !== null) rows.push({ key: 'avgFps', label: t('steam.stat.fpsAvg'), value: localizeNumbers(`${Math.round(input.avgFps)}`, numberFormat) });
  if (input.low1Fps !== null) rows.push({ key: 'low1Fps', label: t('steam.stat.fps1pctLow'), value: localizeNumbers(`${Math.round(input.low1Fps)}`, numberFormat) });
  if (input.maxCpuTemp !== null) rows.push({ key: 'maxCpuTemp', label: t('frames.reports.stat.maxCpuTemp'), value: formatTemp(input.maxCpuTemp, tempUnit, numberFormat) });
  if (input.maxGpuTemp !== null) rows.push({ key: 'maxGpuTemp', label: t('frames.reports.stat.maxGpuTemp'), value: formatTemp(input.maxGpuTemp, tempUnit, numberFormat) });
  rows.push({ key: 'displayMode', label: t('frames.session.displayMode'), value: input.fullscreen ? t('frames.session.fullscreen') : t('frames.session.windowed') });
  rows.push({ key: 'frameCap', label: t('frames.session.frameCap'), value: input.capped ? t('steam.fps.capped') : t('frames.session.uncapped') });
  return rows;
}
