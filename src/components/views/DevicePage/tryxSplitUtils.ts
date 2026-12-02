import type { TryxMediaItem, TryxSplitArea, TryxSplitBadgeSize, TryxSplitAreaOverlay, TryxSplitColor, TryxSplitSnapshot } from '../../../api/tryx';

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

export const TRYX_SPLIT_BADGE_SIZES: readonly TryxSplitBadgeSize[] = ['normal', 'large'];

export const TRYX_SPLIT_BADGE_SIZE_LABEL_KEYS: Record<TryxSplitBadgeSize, string> = {
  normal: 'devices.tryx.splitBadgeSizeNormal',
  large: 'devices.tryx.splitBadgeSizeLarge',
};

/** An absent or unknown size reads as normal, as the service does. */
export function splitBadgeSize(overlay: TryxSplitAreaOverlay): TryxSplitBadgeSize {
  return overlay.badgeSize === 'large' ? 'large' : 'normal';
}

/** Status poll cadence of the device page. */
export const TRYX_STATUS_POLL_MS = 4000;

/** The swap exchanges the gallery tags along with the clips: left becomes right and the reverse. */
export function swapSplitMediaAreas(items: readonly TryxMediaItem[]): TryxMediaItem[] {
  return items.map(m => (m.area === 'left' ? { ...m, area: 'right' as const } : m.area === 'right' ? { ...m, area: 'left' as const } : m));
}

const MEDIA_EXTENSION = /\.(png|jpe?g|gif|webp|bmp|mp4|mov|m4v|webm|mkv|avi)$/i;

/** Gallery card name: the device filename or label without the encode suffix or the source extension, like the full-screen gallery. */
export function splitClipLabel(item: TryxMediaItem): string {
  const base = item.label ?? (item.name.split('.h264_')[0] || item.name);
  return base.replace(MEDIA_EXTENSION, '');
}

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

/** The clips an area's gallery lists: its own plus the untagged ones, so a service without tags lists all in both. */
export function splitMediaForArea(items: readonly TryxMediaItem[], area: TryxSplitArea): TryxMediaItem[] {
  return items.filter(m => !m.area || m.area === area);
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

/** True when the clip belongs in the split library. */
export function isSplitClip(name: string): boolean {
  return name.endsWith(SPLIT_CLIP_SUFFIX);
}

/** Library item for a clip name, so an area keeps a preview when the list lags behind. */
export function findSplitClip(items: readonly TryxMediaItem[], name: string): TryxMediaItem | undefined {
  return name ? items.find(m => m.name === name) : undefined;
}

// Compared with badgeSize normalized, so an older service that omits it still settles an optimistic override.
// The slideshow's status-only paused flag is left out, since an edit never carries a fresh one.
const comparable = (o: TryxSplitAreaOverlay): string => {
  const { slideshow, ...rest } = o;
  const show = slideshow && { enabled: slideshow.enabled, intervalSec: slideshow.intervalSec, shuffle: slideshow.shuffle, finishVideos: slideshow.finishVideos };
  return JSON.stringify({ ...rest, badgeSize: splitBadgeSize(o), slideshow: show });
};
const sameSplitOverlay = (a: TryxSplitAreaOverlay, b: TryxSplitAreaOverlay): boolean => comparable(a) === comparable(b);

/** Compares the user-visible split state, ignoring the sensor and font catalogs. */
export function sameSplitState(a: TryxSplitSnapshot, b: TryxSplitSnapshot): boolean {
  return a.enabled === b.enabled
    && a.leftMedia === b.leftMedia
    && a.rightMedia === b.rightMedia
    && sameSplitOverlay(a.left, b.left)
    && sameSplitOverlay(a.right, b.right);
}
