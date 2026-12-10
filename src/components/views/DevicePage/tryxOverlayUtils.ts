// Pure helpers for the Tryx overlay WYSIWYG editor: font -> CSS mapping,
// panel-to-preview scale math, drag clamping, docked-layout math, the
// monitoring sensor-picker option lists, and media storage percent math.
// Kept free of React/DOM so they are unit-testable.

import type { CSSProperties } from 'react';
import type { TryxOverlay, TryxOverlayItem } from '../../../api/tryx';
import type { HardwareSensor } from '../../../hooks/useSensors';
import { bareSensorLabel, prefixedSensorLabel } from '../../../panel/widgets/monitoring/sensorNames';
import { sensorTypeLabel } from '../../../panel/widgets/monitoring/sensorTypeLabel';
import { batteryLevelDecimals } from '../../../panel/widgets/batteries/batteriesData';
import { decimalsForType, toFixedAway } from '../../../panel/widgets/monitoring/sensorValueFormat';
import { SENSOR_CATEGORIES } from '../../../panel/widgets/monitoring/sensorCategories';
import { DATE_FORMATS, formatDate, localizeNumbers, resolveHour12, type DateFormat, type NumberFormat, type TimeFormat } from '../../../lib/units';

// Only the panel canvas's height matters here - every scaled metric below is
// a fraction of it (width plays no part in the font/offset math).
export const TRYX_PANEL_HEIGHT = 1080;
export const TRYX_VALUE_FONT_PANEL_PX = 130;
export const TRYX_LABEL_FONT_PANEL_PX = 52;
export const TRYX_LABEL_OFFSET_PANEL_PX = 150;

/** Clamp a normalized drag coordinate to the on-canvas 0..1 range. */
export function clampUnit(n: number): number {
  return Math.max(0, Math.min(1, n));
}

// Fixed device-firmware vocabulary forwarded verbatim to the `/tryx/overlay`
// font field - the wire value the panel firmware parses, not freely
// translatable UI chrome.
export const TRYX_FONTS = [
  'roboto-regular',
  'roboto-thin',
  'roboto-light',
  'roboto-medium',
  'roboto-bold',
  'roboto-black',
  'roboto-italic',
  'roboto-condensed',
  'monospace',
] as const;

export type TryxOverlayFont = (typeof TRYX_FONTS)[number];

export const TRYX_FONT_LABEL_KEYS: Record<TryxOverlayFont, string> = {
  'roboto-regular': 'devices.tryx.fontRegular',
  'roboto-thin': 'devices.tryx.fontThin',
  'roboto-light': 'devices.tryx.fontLight',
  'roboto-medium': 'devices.tryx.fontMedium',
  'roboto-bold': 'devices.tryx.fontBold',
  'roboto-black': 'devices.tryx.fontBlack',
  'roboto-italic': 'devices.tryx.fontItalic',
  'roboto-condensed': 'devices.tryx.fontCondensed',
  monospace: 'devices.tryx.fontMonospace',
};

/**
 * CSS approximation of a panel font option. The panel firmware renders a
 * bundled Roboto family that isn't shipped to the dashboard, so each variant
 * maps to the closest weight/style on the app's own font stack - positioning
 * and size fidelity matter more than the exact glyph shapes here.
 */
export function tryxFontCssStyle(font: string): CSSProperties {
  switch (font) {
    case 'roboto-thin': return { fontFamily: 'var(--font-sans)', fontWeight: 100 };
    case 'roboto-light': return { fontFamily: 'var(--font-sans)', fontWeight: 300 };
    case 'roboto-medium': return { fontFamily: 'var(--font-sans)', fontWeight: 500 };
    case 'roboto-bold': return { fontFamily: 'var(--font-sans)', fontWeight: 700 };
    case 'roboto-black': return { fontFamily: 'var(--font-sans)', fontWeight: 900 };
    case 'roboto-italic': return { fontFamily: 'var(--font-sans)', fontWeight: 400, fontStyle: 'italic' };
    case 'roboto-condensed': return { fontFamily: 'var(--font-sans)', fontWeight: 400, fontStretch: 'condensed' };
    case 'monospace': return { fontFamily: 'var(--font-mono)', fontWeight: 400 };
    default: return { fontFamily: 'var(--font-sans)', fontWeight: 400 };
  }
}

/**
 * Scales a panel-space pixel metric (against `TRYX_PANEL_HEIGHT`) by the
 * global size percent, into the preview's own pixel space. Mirrors the
 * panel firmware's own layout formula exactly, so the two stay pixel-for-
 * pixel proportional at any preview size.
 */
export function scalePanelMetric(panelPx: number, sizePercent: number, previewHeightPx: number): number {
  return (panelPx * (sizePercent / 100) / TRYX_PANEL_HEIGHT) * previewHeightPx;
}

// ── Alignment ────────────────────────────────────────────────────────────────

export const TRYX_OVERLAY_ALIGNS = ['left', 'center', 'right'] as const;
export type TryxOverlayAlign = (typeof TRYX_OVERLAY_ALIGNS)[number];

export const TRYX_OVERLAY_ALIGN_LABEL_KEYS: Record<TryxOverlayAlign, string> = {
  left: 'devices.tryx.alignLeft',
  center: 'devices.tryx.alignCenter',
  right: 'devices.tryx.alignRight',
};

export function isTryxOverlayAlign(value: unknown): value is TryxOverlayAlign {
  return typeof value === 'string' && (TRYX_OVERLAY_ALIGNS as readonly string[]).includes(value);
}

/** CSS text-justification for a preview stat, matching the panel's own render. */
export function tryxOverlayJustifyStyle(align: TryxOverlayAlign): CSSProperties {
  switch (align) {
    case 'center': return { textAlign: 'center', transform: 'translateX(-50%)' };
    case 'right': return { textAlign: 'right', transform: 'translateX(-100%)' };
    default: return { textAlign: 'left' };
  }
}

// Anchor x per alignment (justification-side inset from the panel edge / center).
const DOCKED_ALIGN_X: Record<TryxOverlayAlign, number> = { left: 0.04, center: 0.5, right: 0.96 };
// Vertical gap between stacked stats; sized so a full stack of four, centered,
// still keeps the last stat's label on-panel.
const DOCKED_Y_STEP = 0.24;

/**
 * Docked-mode anchor for the nth of `enabledCount` stacked stats (0-based): x
 * follows the current text alignment; y stacks the stats a step apart and
 * centers the whole stack vertically, so a single stat sits at the panel's
 * vertical center and N stats straddle it evenly.
 */
export function dockedOverlayItemPosition(
  align: TryxOverlayAlign,
  indexAmongEnabled: number,
  enabledCount: number,
): { x: number; y: number } {
  // Each stat occupies ~one step of height; center the whole stack on the panel's
  // vertical midpoint, so a lone stat lands at center and N straddle it evenly.
  const firstY = 0.5 - (Math.max(1, enabledCount) * DOCKED_Y_STEP) / 2;
  return { x: DOCKED_ALIGN_X[align], y: firstY + indexAmongEnabled * DOCKED_Y_STEP };
}

export interface TryxOverlayLayoutItem {
  enabled: boolean;
  x: number;
  y: number;
}

/**
 * Recomputes x/y for every enabled item from `align`, in slot order, centering
 * the enabled stack vertically. Disabled items are left untouched - they are
 * never sent to the service, so a stale position doesn't matter until re-enabled.
 */
export function applyDockedOverlayLayout<T extends TryxOverlayLayoutItem>(
  items: readonly T[],
  align: TryxOverlayAlign,
): T[] {
  const enabledCount = items.reduce((n, item) => n + (item.enabled ? 1 : 0), 0);
  let enabledIndex = 0;
  return items.map(item => {
    if (!item.enabled) return item;
    const pos = dockedOverlayItemPosition(align, enabledIndex, enabledCount);
    enabledIndex += 1;
    return { ...item, x: pos.x, y: pos.y };
  });
}

// ── Sensor picker (monitoring library) ──────────────────────────────────────

// The shared SENSOR_CATEGORIES (same values, same order) so the Tryx overlay
// picker and the monitoring widget picker can never list different hardware
// groups, plus the overlay-only clock pseudo-device the service renders itself.
export const TRYX_SENSOR_GROUPS = [...SENSOR_CATEGORIES, 'clock'] as const;
export type TryxSensorGroup = (typeof TRYX_SENSOR_GROUPS)[number];

export const TRYX_SENSOR_GROUP_LABEL_KEYS: Record<TryxSensorGroup, string> = {
  quick: 'devices.tryx.deviceQuick',
  cpu: 'devices.tryx.deviceCpu',
  gpu: 'devices.tryx.deviceGpu',
  memory: 'devices.tryx.deviceMemory',
  motherboard: 'devices.tryx.deviceMotherboard',
  storage: 'devices.tryx.deviceStorage',
  network: 'devices.tryx.deviceNetwork',
  fps: 'devices.tryx.deviceFps',
  clock: 'devices.tryx.deviceClock',
};

// Picker order: the small Date & Time group leads, then the hardware groups.
export const TRYX_SENSOR_GROUP_DISPLAY_ORDER: readonly TryxSensorGroup[] = ['clock', ...SENSOR_CATEGORIES];

export function isTryxSensorGroup(value: unknown): value is TryxSensorGroup {
  return typeof value === 'string' && (TRYX_SENSOR_GROUPS as readonly string[]).includes(value);
}

export type TryxSensorsByGroup = Readonly<Record<TryxSensorGroup, readonly HardwareSensor[]>>;

export interface TryxSensorOption {
  value: string;
  /** Dropdown row text, disambiguated with the sensor type. */
  optionLabel: string;
  /** Bare sensor name for the dropdown (the device select names the category). */
  bareLabel: string;
  /** "<Device> <Sensor>" (e.g. "CPU Total", "Network In") stored on the item and shown
   *  standalone on the panel/preview, where no device select sits alongside it. */
  prefixedLabel: string;
  type: string;
}

// bareSensorLabel/prefixedSensorLabel only prefix cpu/gpu/memory/network (their
// DEVICE_PREFIXES map); motherboard, fps and clock aren't valid DeviceKey lookups
// there, so they're special-cased here rather than passed through as a type
// error. quick/storage fall through to the generic call below, which already
// returns the name unchanged since neither is in DEVICE_PREFIXES.
function bareLabelForGroup(group: TryxSensorGroup, name: string): string {
  if (group === 'motherboard' || group === 'fps' || group === 'clock') return name;
  return bareSensorLabel(group, name) || name;
}

function prefixedLabelForGroup(group: TryxSensorGroup, name: string): string {
  // The time/date text speaks for itself, and a translated label would hit the
  // panel font and go stale on a language switch, so clock items send none.
  if (group === 'clock') return '';
  if (group === 'motherboard' || group === 'fps') return name;
  return prefixedSensorLabel(group, name);
}

/**
 * Sensor options for one device group, deduped by id - mirrors
 * MonitoringSettings' `sensorsForDevice`.
 */
export function tryxSensorOptionsForGroup(
  group: TryxSensorGroup,
  sensorsByGroup: TryxSensorsByGroup,
  t?: (key: string) => string,
): TryxSensorOption[] {
  const seen = new Set<string>();
  const options: TryxSensorOption[] = [];
  for (const s of sensorsByGroup[group] ?? []) {
    if (!s.id || seen.has(s.id)) continue;
    seen.add(s.id);
    const bareLabel = bareLabelForGroup(group, s.name);
    const prefixedLabel = prefixedLabelForGroup(group, s.name);
    const optionLabel = group === 'quick' || group === 'clock' ? bareLabel : `${bareLabel} (${sensorTypeLabel(s.type, t)})`;
    options.push({ value: s.id, bareLabel, prefixedLabel, type: s.type, optionLabel });
  }
  return options;
}

// Representative placeholder per sensor type, shown when no live reading is
// available for the picked sensor (e.g. right after picking it, before the
// next websocket frame, or a sensor that has since disappeared).
const SENSOR_TYPE_PLACEHOLDERS: Record<string, string> = {
  Temperature: '45°C',
  Load: '34%',
  Level: '80%',
  Clock: '4.70GHz',
  Frequency: '6000MHz',
  Voltage: '1.25V',
  Power: '65W',
  Fan: '1200RPM',
  Data: '8.2GB',
  SmallData: '512MB',
  Rate: '12.4MB/s',
  Framerate: '60fps',
  FrameTime: '16.7ms',
};

export function tryxSensorPlaceholder(sensorType: string): string {
  return SENSOR_TYPE_PLACEHOLDERS[sensorType] ?? '--';
}

// Mirror the service's TryxPanoramaHub.FormatSensorValue byte-for-byte: the panel
// firmware renders exactly this string, so the preview must round the same way. The
// number comes from the shared per-type decimals rule (and the whole-numbers setting);
// the unit is the panel's own, with no space.
export function formatTryxSensorValue(sensorType: string, value: number, wholeNumbers = false): string {
  const decimals = decimalsForType(sensorType, wholeNumbers);
  const number = decimals === null || !Number.isFinite(value) ? null : toFixedAway(value, decimals);
  const shown = number ?? String(value);
  switch (sensorType) {
    case 'Temperature': return `${shown}°C`;
    case 'Load':
    case 'Control':
    case 'Level': return `${shown}%`;
    case 'Clock':
    case 'Frequency': return `${shown}MHz`;
    case 'Voltage': return `${shown}V`;
    case 'Current': return `${shown}A`;
    case 'Data': return `${value.toFixed(1)}GB`;
    case 'SmallData': return `${Math.round(value)}MB`;
    case 'Power': return `${shown}W`;
    case 'Flow': return `${shown}L/h`;
    case 'Noise': return `${shown}dBA`;
    case 'Fan': return `${shown}RPM`;
    // Device-side LHM types these 'Throughput'; the web network topic types them 'Rate'. Both
    // are bytes/sec, so the panel and preview render identically.
    case 'Rate':
    case 'Throughput': return formatTryxThroughput(value);
    case 'Framerate': return `${shown}fps`;
    case 'FrameTime': return `${shown}ms`;
    default: return String(value);
  }
}

// Throughput sensors (network up/down) are bytes/sec; scale to the largest fitting unit so the
// overlay shows a readable rate, not the raw byte count suffixed with MB/s. Mirrors the service.
function formatTryxThroughput(bytesPerSec: number): string {
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / 1024 / 1024).toFixed(1)}MB/s`;
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(1)}KB/s`;
  return `${Math.round(bytesPerSec)}B/s`;
}

export const TRYX_CLOCK_SENSOR_IDS = ['time', 'date', 'datetime'] as const;
export type TryxClockSensorId = (typeof TRYX_CLOCK_SENSOR_IDS)[number];

/**
 * Synthetic picker entries for the clock pseudo-device. The service renders the
 * text itself, so these only feed the dropdown; `nameFor` supplies the
 * translated label.
 */
export function tryxClockSensors(nameFor: (id: TryxClockSensorId) => string): HardwareSensor[] {
  return TRYX_CLOCK_SENSOR_IDS.map(id => ({
    id,
    name: nameFor(id),
    type: 'Text',
    value: 0,
    units: '',
    formatted: '',
    parent: { id: 'clock', name: 'Clock' },
  }));
}

export interface TryxClockPreviewContext {
  now: Date;
  timeFormat: TimeFormat;
  dateFormat: DateFormat;
  /** The service's resolved OS hour cycle; only read for a 'system' time format. Browser fallback when absent. */
  systemClock12h?: boolean;
}

// Mirrors TryxPanoramaHub.FormatClockValue: the service text is English and
// locale-independent. The 'system' date is 'ddd, mmm d'; 'system' time follows
// the service's resolved OS 12h/24h setting (the browser's hour cycle when an
// older service does not report it), still rendered as HH:mm or h:mm AM/PM.
const CLOCK_DEFAULT_DATE_FORMAT: DateFormat = 'ddd, mmm d';

function clockTimeText(now: Date, timeFormat: TimeFormat, systemClock12h?: boolean): string {
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const twelve = timeFormat === 'system' && systemClock12h !== undefined ? systemClock12h : resolveHour12(timeFormat);
  if (twelve) return `${now.getHours() % 12 || 12}:${minutes} ${now.getHours() < 12 ? 'AM' : 'PM'}`;
  return `${String(now.getHours()).padStart(2, '0')}:${minutes}`;
}

function clockDateText(now: Date, dateFormat: DateFormat): string {
  const pattern = dateFormat !== 'system' && DATE_FORMATS.includes(dateFormat) ? dateFormat : CLOCK_DEFAULT_DATE_FORMAT;
  return formatDate(now, pattern, { locale: 'en-US' });
}

/** Local time/date text for the WYSIWYG preview, byte-identical to what the panel renders. */
export function formatTryxClockPreview(sensorId: string, ctx: TryxClockPreviewContext): string {
  const { now, timeFormat, dateFormat, systemClock12h } = ctx;
  if (sensorId === 'date') return clockDateText(now, dateFormat);
  if (sensorId === 'datetime') return `${clockDateText(now, dateFormat)}  ${clockTimeText(now, timeFormat, systemClock12h)}`;
  return clockTimeText(now, timeFormat, systemClock12h);
}

/**
 * Live sensor value formatted exactly as the panel firmware renders it (see
 * {@link formatTryxSensorValue}) if the page currently has the reading, else a
 * type-appropriate placeholder.
 */
export function tryxOverlayPreviewValue(
  device: TryxSensorGroup,
  sensorId: string,
  fallbackType: string,
  sensorsByGroup: TryxSensorsByGroup,
  wholeNumbers = false,
  clock?: TryxClockPreviewContext,
): string {
  if (device === 'clock') return clock ? formatTryxClockPreview(sensorId, clock) : tryxSensorPlaceholder('');
  const live = (sensorsByGroup[device] ?? []).find(s => s.id === sensorId);
  if (!live) return tryxSensorPlaceholder(fallbackType);
  // The panel shows the service's word for a charging or coarse peripheral level, as TryxPanoramaHub.FormatSensorValue does.
  if (live.charging || live.coarse) return live.formatted;
  if (batteryLevelDecimals(live) === 0) return `${Math.round(live.value)}%`;
  return formatTryxSensorValue(live.type, live.value, wholeNumbers);
}

// ── Media storage ────────────────────────────────────────────────────────────

// Fixed spec across every Tryx Panorama model; the panel itself reports no
// capacity, only bytes used. Must mirror TryxPanoramaHub.MediaCapacityBytes.
export const TRYX_STORAGE_CAPACITY_BYTES = 2 * 1024 * 1024 * 1024;

/** Remaining panel storage as a 0..100 percent (clamped) of the fixed capacity. */
export function tryxStorageFreePercent(usedBytes: number): number {
  const pct = ((TRYX_STORAGE_CAPACITY_BYTES - usedBytes) / TRYX_STORAGE_CAPACITY_BYTES) * 100;
  return Math.max(0, Math.min(100, pct));
}

/** Remaining panel storage -> "99.4%" (one decimal). Shown on the web page,
 *  not the panel itself, so it follows the app's number format setting. */
export function formatTryxStorageFreePercent(usedBytes: number, numberFormat: NumberFormat): string {
  return localizeNumbers(`${tryxStorageFreePercent(usedBytes).toFixed(1)}%`, numberFormat);
}

// ── Overlay value: the one editable shape shared by full screen and each split area ──

export interface OverlayItemState {
  enabled: boolean;
  device: TryxSensorGroup;
  sensorId: string;
  /** Concise label sent to the service and shown on the panel/preview. */
  label: string;
  /** Sensor type at pick time - local-only fallback for the preview
   *  placeholder if the live sensor later drops out; never sent to the service. */
  sensorType: string;
  /** Normalized justification anchor / top of the value text, 0..1. */
  x: number;
  y: number;
}

export interface TryxOverlayValue {
  items: OverlayItemState[];
  font: string;
  /** Percent. */
  size: number;
  color: string;
  align: TryxOverlayAlign;
  docked: boolean;
}

export const OVERLAY_ITEM_SLOTS = [0, 1, 2, 3] as const;
export const DEFAULT_OVERLAY_ALIGN: TryxOverlayAlign = 'left';
export const DEFAULT_OVERLAY_DOCKED = true;

export const DEFAULT_OVERLAY_VALUE: TryxOverlayValue = {
  items: applyDockedOverlayLayout(
    OVERLAY_ITEM_SLOTS.map(i => ({
      enabled: i === 0,
      device: 'quick' as TryxSensorGroup,
      sensorId: '',
      label: '',
      sensorType: '',
      // Staggered per-slot seed so a slot enabled while UNDOCKED lands somewhere
      // sensible, not at the panel origin; applyDockedOverlayLayout re-centers the
      // enabled subset below.
      ...dockedOverlayItemPosition(DEFAULT_OVERLAY_ALIGN, i, OVERLAY_ITEM_SLOTS.length),
    })),
    DEFAULT_OVERLAY_ALIGN,
  ),
  font: TRYX_FONTS[0],
  size: 100,
  color: '#ffffff',
  align: DEFAULT_OVERLAY_ALIGN,
  docked: DEFAULT_OVERLAY_DOCKED,
};

/** The editable value for a wire overlay (status, or a split area's overlay); an absent one gives the default. */
export function overlayValueFromWire(wire: TryxOverlay | undefined | null): TryxOverlayValue {
  if (!wire) return DEFAULT_OVERLAY_VALUE;
  const items = wire.items ?? [];
  const align = isTryxOverlayAlign(wire.align) ? wire.align : DEFAULT_OVERLAY_ALIGN;
  const docked = wire.docked ?? DEFAULT_OVERLAY_DOCKED;
  const built: OverlayItemState[] = OVERLAY_ITEM_SLOTS.map(i => {
    const item = items[i];
    if (!item) {
      // Staggered seed so enabling this slot while undocked lands it somewhere
      // sensible, not at the panel origin. Fresh slots default to the Quick group.
      const pos = dockedOverlayItemPosition(align, i, OVERLAY_ITEM_SLOTS.length);
      return { enabled: false, device: 'quick' as TryxSensorGroup, sensorId: '', label: '', sensorType: '', x: pos.x, y: pos.y };
    }
    return {
      enabled: true,
      // A saved item with a bad device falls back to always-present cpu.
      device: isTryxSensorGroup(item.device) ? item.device : 'cpu',
      sensorId: item.sensorId,
      label: item.label,
      sensorType: '',
      x: clampUnit(item.x),
      y: clampUnit(item.y),
    };
  });
  return {
    // A docked stack is recomputed from the enabled count so an old top-aligned config
    // recenters; free (undocked) layouts keep their saved drag positions.
    items: docked ? applyDockedOverlayLayout(built, align) : built,
    font: wire.font ?? TRYX_FONTS[0],
    size: wire.size ?? 100,
    color: wire.color ?? '#ffffff',
    align,
    docked,
  };
}

/** The wire overlay for an editable value: only enabled stats with a sensor are sent. */
export function overlayValueToWire(value: TryxOverlayValue): TryxOverlay {
  const items: TryxOverlayItem[] = value.items
    .filter(i => i.enabled && i.sensorId)
    .map(i => ({ sensorId: i.sensorId, device: i.device, label: i.label, x: i.x, y: i.y }));
  return { items, font: value.font, size: value.size, color: value.color, align: value.align, docked: value.docked };
}

/**
 * Replaces any enabled stat's sensor this machine does not have (a config saved on
 * other hardware, or canned simulator ids) with the group's first real sensor, and
 * keeps the label tracking the current sensor name. Returns the same array when
 * nothing needs fixing, so callers can use identity to skip a state write.
 */
export function reconcileOverlayItems(items: OverlayItemState[], sensorsByGroup: TryxSensorsByGroup): OverlayItemState[] {
  let changed = false;
  const next = items.map(item => {
    if (!item.enabled) return item;
    const options = tryxSensorOptionsForGroup(item.device, sensorsByGroup);
    if (options.length === 0) return item;
    const opt = options.find(o => o.value === item.sensorId);
    if (!opt) {
      changed = true;
      const first = options[0];
      return { ...item, sensorId: first.value, label: first.prefixedLabel, sensorType: first.type };
    }
    if (item.label !== opt.prefixedLabel) {
      changed = true;
      return { ...item, label: opt.prefixedLabel, sensorType: opt.type };
    }
    return item;
  });
  return changed ? next : items;
}
