import type { TryxMediaItem, TryxSplitArea, TryxSplitAreaOverlay, TryxSplitColor, TryxSplitSnapshot } from '../../../api/tryx';
import { TRYX_FONT_LABEL_KEYS, type TryxOverlayFont } from './tryxOverlayUtils';

export const TRYX_SPLIT_AREAS: readonly TryxSplitArea[] = ['left', 'right'];
export const TRYX_SPLIT_COLORS: readonly TryxSplitColor[] = ['white', 'black'];

export const TRYX_SPLIT_AREA_LABEL_KEYS: Record<TryxSplitArea, string> = {
  left: 'devices.tryx.splitAreaLeft',
  right: 'devices.tryx.splitAreaRight',
};

export const TRYX_SPLIT_COLOR_LABEL_KEYS: Record<TryxSplitColor, string> = {
  white: 'devices.tryx.splitColorWhite',
  black: 'devices.tryx.splitColorBlack',
};

/** Picker names for the service's system-info catalog ids. */
export const TRYX_SPLIT_SENSOR_LABEL_KEYS: Record<string, string> = {
  'cpu-temp': 'devices.tryx.splitSensorCpuTemp',
  'cpu-freq': 'devices.tryx.splitSensorCpuFreq',
  'cpu-usage': 'devices.tryx.splitSensorCpuUsage',
  'cpu-power': 'devices.tryx.splitSensorCpuPower',
  'gpu-temp': 'devices.tryx.splitSensorGpuTemp',
  'gpu-freq': 'devices.tryx.splitSensorGpuFreq',
  'gpu-usage': 'devices.tryx.splitSensorGpuUsage',
  'gpu-power': 'devices.tryx.splitSensorGpuPower',
  'mem-freq': 'devices.tryx.splitSensorMemFreq',
  'mem-usage': 'devices.tryx.splitSensorMemUsage',
  datetime: 'devices.tryx.deviceClock',
};

export const SPLIT_CLIP_SUFFIX = '.h264_1120x1080';

/** Neutral overlay for a service that reports none yet. */
export const DEFAULT_SPLIT_AREA: TryxSplitAreaOverlay = {
  sensors: [],
  color: 'white',
  align: 'left',
  font: 'roboto-regular',
  cpuBadge: false,
  gpuBadge: false,
};

export function splitAreaMedia(split: TryxSplitSnapshot, area: TryxSplitArea): string {
  return area === 'left' ? split.leftMedia : split.rightMedia;
}

export function splitAreaOverlay(split: TryxSplitSnapshot, area: TryxSplitArea): TryxSplitAreaOverlay {
  return (area === 'left' ? split.left : split.right) ?? DEFAULT_SPLIT_AREA;
}

/** Returns the snapshot with one area's overlay replaced. */
export function withSplitOverlay(split: TryxSplitSnapshot, area: TryxSplitArea, overlay: TryxSplitAreaOverlay): TryxSplitSnapshot {
  return { ...split, [area]: overlay };
}

/** Returns the snapshot with one area's clip replaced. */
export function withSplitMedia(split: TryxSplitSnapshot, area: TryxSplitArea, name: string): TryxSplitSnapshot {
  return area === 'left' ? { ...split, leftMedia: name } : { ...split, rightMedia: name };
}

/** Exchanges the clips; each area keeps its own overlay, as the service does. */
export function swapSplitMedia(split: TryxSplitSnapshot): TryxSplitSnapshot {
  return { ...split, leftMedia: split.rightMedia, rightMedia: split.leftMedia };
}

/**
 * Adds or removes a system-info id, mirroring the service's normalization
 * (menu order, capped at `max`). Adding past the cap is refused (returns the
 * list unchanged) rather than evicting an earlier pick.
 */
export function toggleSplitSensor(current: readonly string[], id: string, catalogIds: readonly string[], max: number): string[] {
  const has = current.includes(id);
  if (!has && current.length >= max) return [...current];
  const next = has ? current.filter(c => c !== id) : [...current, id];
  return catalogIds.filter(c => next.includes(c));
}

/** Label key for a known font id, or null for one the page has no translation for. */
export function splitFontLabelKey(font: string): string | null {
  return (TRYX_FONT_LABEL_KEYS as Record<string, string>)[font as TryxOverlayFont] ?? null;
}

/** Readable name for a font id with no label key, e.g. BitcountSingle-Regular. */
export function humanizeFontId(font: string): string {
  return font
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
}

/** True when the clip belongs in the split library. */
export function isSplitClip(name: string): boolean {
  return name.endsWith(SPLIT_CLIP_SUFFIX);
}

/** Library item for a clip name, so an area keeps a preview when the list lags behind. */
export function findSplitClip(items: readonly TryxMediaItem[], name: string): TryxMediaItem | undefined {
  return name ? items.find(m => m.name === name) : undefined;
}

/** Compares the user-visible split state, ignoring the sensor and font catalogs. */
export function sameSplitState(a: TryxSplitSnapshot, b: TryxSplitSnapshot): boolean {
  return a.enabled === b.enabled
    && a.leftMedia === b.leftMedia
    && a.rightMedia === b.rightMedia
    && JSON.stringify(a.left) === JSON.stringify(b.left)
    && JSON.stringify(a.right) === JSON.stringify(b.right);
}
