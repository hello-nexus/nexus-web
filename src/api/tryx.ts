// Tryx Panorama AIO (cooler-mounted screen) device endpoints. Mirrors the
// downloadable SDK app's tryx.* host actions one-to-one for the native
// curated device page.

import { fetchService, postService, postServiceForm, resolveHttp } from './service';
import { getTokenSync } from './auth';
import { isTryxSimulated } from '../lib/tryxSimulation';
import { serializeCrop, type NormalizedCrop } from '../components/common/MediaCropper/mediaCrop';

// <video>/<img> element loads can't send a Bearer header, so the authenticated
// media-file URL carries the session token as a query param (the server's
// ExtractBearerOrQueryToken accepts ?token=), same as the WS URL.
function tokenParam(): string {
  const t = getTokenSync();
  return t ? `token=${encodeURIComponent(t)}` : '';
}

export interface TryxState {
  serial: string;
  adbSerial: string;
  portName: string;
  modelName: string;
  productId: string;
  screenEnabled: boolean;
  brightness: number;
  /** Clockwise degrees the overlay and new uploads are turned for a rotated mount. Absent from an older service. */
  rotation?: number;
  currentMedia: string;
  currentMediaIsCustom: boolean;
  lastConnectedMs: number;
  lastFrameMs: number;
}

export interface TryxOverlayItem {
  sensorId: string;
  device: string;
  label: string;
  /** Normalized justification anchor / top of the value text, 0..1. */
  x: number;
  y: number;
}

export interface TryxOverlay {
  items: TryxOverlayItem[];
  font: string;
  /** Percent, 50..150. */
  size: number;
  color: string;
  align: 'left' | 'center' | 'right';
  docked: boolean;
}

/** Custom-upload slideshow: the gallery widget's four knobs, paced by the service. */
export interface TryxSlideshow {
  enabled: boolean;
  /** Seconds each clip holds; one of SLIDESHOW_INTERVALS. */
  intervalSec: number;
  shuffle: boolean;
  finishVideos: boolean;
  /** Read-only: the host does not advance while Play Mode is Loop/Shuffle or split is on. Ignored in request bodies. */
  paused?: boolean;
}

export const DEFAULT_TRYX_SLIDESHOW: TryxSlideshow = {
  enabled: false,
  intervalSec: 10,
  shuffle: false,
  finishVideos: true,
};

export interface TryxStatus {
  connected: boolean;
  state: TryxState | null;
  // The panel reports no total capacity, so these are used-only figures.
  mediaUsedBytes: number;
  mediaFileCount: number;
  overlay: TryxOverlay;
  /** Absent from a service that predates the slideshow. */
  slideshow?: TryxSlideshow;
  /** Absent/null = on. */
  sleepWhenLocked?: boolean | null;
  /** The service's resolved OS hour cycle, used for a 'system' time format. Absent from an older service. */
  systemClock12h?: boolean;
  /** Full-screen Play Mode, run by the panel. Absent from an older service. */
  playMode?: TryxPlayMode;
  /** Screen Splitting. Absent from a service that predates it. */
  split?: TryxSplitSnapshot;
}

export type TryxSplitArea = 'left' | 'right';
export type TryxSplitColor = 'white' | 'black';

export type TryxSplitBadgeSize = 'normal' | 'large';

/** One split area's overlay; sent whole on every edit. */
export interface TryxSplitAreaOverlay {
  /** Catalog ids, at most TryxSplitSnapshot.maxSensors. */
  sensors: string[];
  color: TryxSplitColor;
  align: 'left' | 'center' | 'right';
  font: string;
  cpuBadge: boolean;
  gpuBadge: boolean;
  /** Absent from an older service, which reads as normal. */
  badgeSize?: TryxSplitBadgeSize;
  /** Per-area slideshow. Absent from an older service. Never sent with the overlay. */
  slideshow?: TryxSlideshow;
}

export interface TryxSplitSensor {
  id: string;
  label: string;
  unit: string;
}

export interface TryxSplitFont {
  id: string;
  label: string;
}

export interface TryxSplitSnapshot {
  /** Full Screen (false) / Split (true). */
  enabled: boolean;
  /** 1:1 clip names; empty = none. */
  leftMedia: string;
  rightMedia: string;
  left: TryxSplitAreaOverlay;
  right: TryxSplitAreaOverlay;
  /** The picker catalog, in the vendor menu order. */
  sensors: TryxSplitSensor[];
  maxSensors: number;
  fonts: TryxSplitFont[];
  /** Split is on but an area has no clip, so the panel stays on the full-screen frame. Absent from an older service. */
  waitingForClips?: boolean;
}

export const TRYX_PLAY_MODES = ['single', 'shuffle', 'loop'] as const;
export type TryxPlayMode = (typeof TRYX_PLAY_MODES)[number];

export interface TryxPreset {
  id: string;
  name: string;
  thumb?: string;
}

export interface TryxMediaItem {
  name: string;
  thumb?: string;
  durationSec: number;
  /** Human name for media Nexus did not upload (from Kanali's library); shown instead of the device filename. */
  label?: string;
  /** Split gallery only: the area this clip belongs to. Absent or null means both; an older service omits it. */
  area?: TryxSplitArea | null;
}

interface OkResponse {
  ok?: boolean;
  error?: boolean;
  msg?: string;
}

function isOk(r: OkResponse | null): boolean {
  return !!r && r.ok !== false && r.error !== true;
}

const SIM_SPLIT_SENSOR_IDS = [
  'cpu-temp', 'cpu-freq', 'cpu-usage', 'cpu-power', 'gpu-temp', 'gpu-freq', 'gpu-usage', 'gpu-power', 'mem-freq', 'mem-usage', 'datetime',
];

const SIM_SPLIT_AREA: TryxSplitAreaOverlay = {
  sensors: [], color: 'white', align: 'left', font: 'roboto-regular', cpuBadge: false, gpuBadge: false,
  badgeSize: 'normal', slideshow: { ...DEFAULT_TRYX_SLIDESHOW, paused: false },
};

const simThumb = (hue: number): string =>
  `data:image/svg+xml;base64,${btoa(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'><rect width='96' height='96' fill='hsl(${hue} 55% 45%)'/></svg>`)}`;

// Simulated 1:1 gallery: one clip per area plus a shared one.
let simSplitMedia: TryxMediaItem[] = [
  { name: 'sim-left.h264_1120x1080', thumb: simThumb(200), durationSec: 5, area: 'left' },
  { name: 'sim-right.h264_1120x1080', thumb: simThumb(20), durationSec: 5, area: 'right' },
  { name: 'sim-both.h264_1120x1080', thumb: simThumb(120), durationSec: 5 },
];

const SIM_SPLIT: TryxSplitSnapshot = {
  enabled: false,
  leftMedia: 'sim-left.h264_1120x1080',
  rightMedia: 'sim-right.h264_1120x1080',
  left: { ...SIM_SPLIT_AREA, sensors: ['cpu-temp', 'gpu-usage'], cpuBadge: true, gpuBadge: true },
  right: { ...SIM_SPLIT_AREA, sensors: ['mem-usage'], align: 'right' },
  sensors: SIM_SPLIT_SENSOR_IDS.map(id => ({ id, label: id, unit: '' })),
  maxSensors: 3,
  fonts: [{ id: 'roboto-regular', label: 'Roboto' }],
};

// Dev-tools simulated device: a static "connected" snapshot so the page renders
// a wallpaper + overlay with no hardware. Writes are no-ops (the page's own
// optimistic state carries edits); status is served once (the page skips polling
// in sim mode, so this never overrides those edits).
const SIM_STATUS: TryxStatus = {
  connected: true,
  state: {
    serial: 'SIMULATED',
    adbSerial: '',
    portName: 'sim',
    modelName: 'Tryx Panorama',
    productId: '391A:1011',
    screenEnabled: true,
    brightness: 80,
    currentMedia: 'default_01.mp4.h264_2240x1080',
    currentMediaIsCustom: false,
    lastConnectedMs: 0,
    lastFrameMs: 0,
  },
  mediaFileCount: 8,
  mediaUsedBytes: 50305560,
  overlay: {
    // Empty sensorId + distinct groups: the page's reconcile effect fills each
    // from the host's first real CPU/GPU/Memory sensor, so the simulator shows
    // live values on any machine instead of hardware-specific canned ids.
    items: [
      { sensorId: '', device: 'cpu', label: '', x: 0.04, y: 0.10 },
      { sensorId: '', device: 'gpu', label: '', x: 0.04, y: 0.30 },
      { sensorId: '', device: 'memory', label: '', x: 0.04, y: 0.50 },
    ],
    font: 'roboto-regular',
    size: 100,
    color: '#ffffff',
    align: 'left',
    docked: true,
  },
  slideshow: DEFAULT_TRYX_SLIDESHOW,
  split: SIM_SPLIT,
};

export function getTryxStatus(): Promise<TryxStatus | null> {
  if (isTryxSimulated()) return Promise.resolve(SIM_STATUS);
  return fetchService<TryxStatus>('/tryx/status');
}

export async function setTryxEnabled(enable: boolean): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/enable', { enable }));
}

export async function setTryxBrightness(value: number): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/brightness', { value }));
}

/** Quarter-turn screen rotations the service accepts. */
export const TRYX_ROTATIONS = [0, 90, 180, 270] as const;
export type TryxRotation = (typeof TRYX_ROTATIONS)[number];

export function normalizeTryxRotation(value: number | undefined): TryxRotation {
  return TRYX_ROTATIONS.includes(value as TryxRotation) ? (value as TryxRotation) : 0;
}

export async function setTryxRotation(degrees: TryxRotation): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/rotation', { degrees }));
}

export async function setTryxPlayMode(mode: TryxPlayMode): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/play-mode', { mode }));
}

export async function setTryxSleepWhenLocked(enable: boolean): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/sleep-when-locked', { enable }));
}

export async function getTryxPresets(): Promise<TryxPreset[]> {
  const r = await fetchService<{ presets: TryxPreset[] }>('/tryx/presets');
  return r?.presets ?? [];
}

export async function setTryxPreset(id: string): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/preset', { id }));
}

export async function getTryxMedia(): Promise<TryxMediaItem[]> {
  if (isTryxSimulated()) return [];
  const r = await fetchService<{ media: TryxMediaItem[] }>('/tryx/media');
  return r?.media ?? [];
}

export async function selectTryxMedia(name: string): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/media/select', { name }));
}

export async function deleteTryxMedia(name: string): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/media/delete', { name }));
}

export async function setTryxSlideshow(slideshow: TryxSlideshow): Promise<boolean> {
  if (isTryxSimulated()) return true;
  const body = { enabled: slideshow.enabled, intervalSec: slideshow.intervalSec, shuffle: slideshow.shuffle, finishVideos: slideshow.finishVideos };
  return isOk(await postService<OkResponse>('/tryx/slideshow', body));
}

export async function setTryxOverlay(overlay: {
  items: TryxOverlayItem[];
  font: string;
  size: number;
  color: string;
  align: 'left' | 'center' | 'right';
  docked: boolean;
}): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/overlay', overlay));
}

// Panorama screen media resolution (2:1).
export const TRYX_MEDIA_WIDTH = 858;
export const TRYX_MEDIA_HEIGHT = 428;

export async function uploadTryxMedia(
  file: File,
  crop: NormalizedCrop,
  targetWidth = TRYX_MEDIA_WIDTH,
  targetHeight = TRYX_MEDIA_HEIGHT,
): Promise<string | null> {
  if (isTryxSimulated()) return null;
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('crop', serializeCrop(crop));
  form.append('targetWidth', String(targetWidth));
  form.append('targetHeight', String(targetHeight));
  const res = await postServiceForm<{ error?: boolean; media?: string }>('/tryx/media', form);
  return res && !res.error && res.media ? res.media : null;
}

/** Authenticated streaming URL for a custom media clip, for a <video> source. */
export function tryxMediaFileUrl(name: string): string {
  const base = resolveHttp(`/tryx/media/file?name=${encodeURIComponent(name)}`);
  const tok = tokenParam();
  return tok ? `${base}&${tok}` : base;
}

export interface TryxCloudMaterial {
  id: number;
  name: string;
  // Absolute, token-carrying cover URL ready for an <img> src (see tokenParam).
  coverUrl: string;
  installed: boolean;
}

export async function getTryxCloudCatalog(): Promise<TryxCloudMaterial[]> {
  if (isTryxSimulated()) return [];
  const r = await fetchService<{ materials: TryxCloudMaterial[] }>('/tryx/cloud/catalog');
  // The server returns a relative cover path; an <img> load can't send a Bearer
  // header, so make it absolute and carry the session token as a query param.
  const tok = tokenParam();
  return (r?.materials ?? []).map(m => {
    const base = resolveHttp(m.coverUrl);
    return { ...m, coverUrl: tok ? `${base}?${tok}` : base };
  });
}

export interface TryxCloudInstallResult {
  ok: boolean;
  msg: string;
}

// The install is a large download + on-device push (10-60s); no client-side
// timeout is applied, matching every other postService call in this file.
export async function installTryxCloudMaterial(id: number): Promise<TryxCloudInstallResult> {
  if (isTryxSimulated()) return { ok: true, msg: '' };
  const r = await postService<OkResponse>('/tryx/cloud/install', { id });
  return { ok: isOk(r), msg: r?.msg ?? '' };
}

// Screen Splitting. Every write applies immediately service-side.

export async function getTryxSplitMedia(): Promise<TryxMediaItem[]> {
  if (isTryxSimulated()) return simSplitMedia;
  const r = await fetchService<{ media: TryxMediaItem[] }>('/tryx/split/media');
  return r?.media ?? [];
}

export async function setTryxSplitMode(enabled: boolean): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/split/mode', { enabled }));
}

export async function setTryxSplitMedia(area: TryxSplitArea, name: string): Promise<boolean> {
  if (isTryxSimulated()) return true;
  return isOk(await postService<OkResponse>('/tryx/split/media', { area, name }));
}

export async function swapTryxSplit(): Promise<boolean> {
  if (isTryxSimulated()) {
    simSplitMedia = simSplitMedia.map(m => (m.area === 'left' ? { ...m, area: 'right' } : m.area === 'right' ? { ...m, area: 'left' } : m));
    return true;
  }
  return isOk(await postService<OkResponse>('/tryx/split/swap', {}));
}

export async function setTryxSplitOverlay(area: TryxSplitArea, overlay: TryxSplitAreaOverlay): Promise<boolean> {
  if (isTryxSimulated()) return true;
  // The service keeps the area's slideshow on an overlay post; it has its own route.
  const body = { ...overlay };
  delete body.slideshow;
  return isOk(await postService<OkResponse>('/tryx/split/overlay', { area, overlay: body }));
}

export async function setTryxSplitSlideshow(area: TryxSplitArea, slideshow: TryxSlideshow): Promise<boolean> {
  if (isTryxSimulated()) return true;
  const body = { enabled: slideshow.enabled, intervalSec: slideshow.intervalSec, shuffle: slideshow.shuffle, finishVideos: slideshow.finishVideos };
  return isOk(await postService<OkResponse>('/tryx/split/slideshow', { area, slideshow: body }));
}

// Split areas are 1:1 halves of the 2:1 panel.
export const TRYX_SPLIT_MEDIA_WIDTH = 1120;
export const TRYX_SPLIT_MEDIA_HEIGHT = 1080;

/** Encodes to the split clip size and assigns it to the area; returns the assigned clip name. */
export async function uploadTryxSplitMedia(file: File, crop: NormalizedCrop, area: TryxSplitArea): Promise<string | null> {
  if (isTryxSimulated()) return null;
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('area', area);
  form.append('crop', serializeCrop(crop));
  const res = await postServiceForm<{ error?: boolean; media?: string }>('/tryx/split/media/upload', form);
  return res && !res.error && res.media ? res.media : null;
}
