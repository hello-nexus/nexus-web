import { normalizeRotate, serializeCrop, type NormalizedCrop } from '../components/common/MediaCropper/mediaCrop';
import { fetchService, putService, postService, postServiceBytes } from './service';

export interface KrakenChannel {
  id: string;
  accessoryName: string;
  ledCount: number;
}

export interface KrakenState {
  isConnected: boolean;
  firmwareVersion: string;
  liquidTempC: number;
  pumpRpm: number;
  pumpDuty: number;
  fanRpm: number;
  fanDuty: number;
  hasLcd: boolean;
  lcdWidth: number;
  lcdHeight: number;
  lcdBrightness: number;
  lcdOrientation: number;
  lcdMode: 'liquid' | 'image' | 'off';
  /** Absent/null = on. */
  lcdSleepWhenLocked?: boolean | null;
  /** True when the attached model plays an uploaded GIF by itself (Kraken Z3 only). */
  lcdGif?: boolean;
  /** True when the service crops an uploaded GIF itself; an older service ignores a crop sent with it. */
  lcdGifCrop?: boolean;
  channels: KrakenChannel[];
}

export interface KrakenLcdPatch {
  brightness?: number;
  orientation?: number;
  mode?: KrakenState['lcdMode'];
  sleepWhenLocked?: boolean;
}

export function getKrakenState(): Promise<KrakenState | null> {
  return fetchService<KrakenState>('/devices/nzxt-kraken/state');
}

export function setKrakenLcd(patch: KrakenLcdPatch): Promise<unknown | null> {
  return putService('/devices/nzxt-kraken/lcd', patch);
}

/** One animation the cooler plays by itself, and the palette it reads. */
export interface KrakenEffect {
  id: string;
  minColors: number;
  maxColors: number;
  directional: boolean;
}

export interface KrakenFirmwareChannel {
  id: string;
  accessoryName: string;
  effect: string;
  speed: number;
  forward: boolean;
  colors: string[];
  /** True while Nexus still pushes frames to this channel, which overrides the animation. */
  nexusDriven: boolean;
}

export interface KrakenFirmwareLighting {
  isConnected: boolean;
  effects: KrakenEffect[];
  channels: KrakenFirmwareChannel[];
}

export interface KrakenFirmwareLightingPatch {
  channel: string;
  effect: string;
  speed: number;
  forward: boolean;
  colors: string[];
}

export function getKrakenFirmwareLighting(): Promise<KrakenFirmwareLighting | null> {
  return fetchService<KrakenFirmwareLighting>('/devices/nzxt-kraken/firmware-lighting');
}

export function setKrakenFirmwareLighting(patch: KrakenFirmwareLightingPatch): Promise<unknown | null> {
  return putService('/devices/nzxt-kraken/firmware-lighting', patch);
}

/** Uploads one full-panel RGBA frame; the service rejects any other length. */
export async function uploadKrakenLcdImage(rgba: Uint8Array): Promise<boolean> {
  const r = await postServiceBytes('/devices/nzxt-kraken/lcd/image', rgba, 'application/octet-stream');
  return r !== null;
}

/** Sends the picked GIF as-is, with the cropper's rectangle when there is one; the service crops, converts and uploads it to the pump. */
export async function uploadKrakenLcdGif(file: Blob, crop?: NormalizedCrop): Promise<boolean> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const query = crop ? `?crop=${encodeURIComponent(serializeCrop(crop))}` : '';
  const r = await postServiceBytes(`/devices/nzxt-kraken/lcd/gif${query}`, bytes, 'image/gif');
  return r !== null;
}

/** Has the service fetch a Klipy GIF by slug, convert it, and upload it to the pump. */
export async function uploadKrakenLcdKlipy(slug: string): Promise<boolean> {
  try {
    const r = await postService<{ error?: boolean }>('/devices/nzxt-kraken/lcd/klipy', { slug });
    return r !== null && !r.error;
  } catch {
    return false;
  }
}

export interface KrakenCropPlan {
  /** Canvas transform (a, b, c, d, e, f) taking source-centered pixels to panel pixels. */
  matrix: [number, number, number, number, number, number];
  /** The part of the source the crop covers, in source pixels. */
  source: { x: number; y: number; w: number; h: number };
}

/**
 * Where a cropper rectangle lands on the panel. The crop is normalized against the oriented
 * frame, which the service builds as a horizontal flip then a clockwise quarter turn (ffmpeg
 * hflip, then transpose), so the same order is applied here. Pure so it runs without a canvas.
 */
export function krakenCropPlan(
  crop: NormalizedCrop,
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
): KrakenCropPlan {
  const rotate = normalizeRotate(crop.rotate);
  const swap = rotate === 90 || rotate === 270;
  const ow = swap ? sourceHeight : sourceWidth;
  const oh = swap ? sourceWidth : sourceHeight;
  // Exact quarter-turn sines and cosines, so no float noise leaks into the pixel edges.
  const cos = rotate === 0 ? 1 : rotate === 180 ? -1 : 0;
  const sin = rotate === 90 ? 1 : rotate === 270 ? -1 : 0;
  const m = crop.mirror ? -1 : 1;
  const cx = crop.x * ow;
  const cy = crop.y * oh;
  const cw = crop.w * ow;
  const ch = crop.h * oh;
  const kx = width / cw;
  const ky = height / ch;
  const matrix: KrakenCropPlan['matrix'] = [kx * cos * m, ky * sin * m, -kx * sin, ky * cos, kx * (ow / 2 - cx), ky * (oh / 2 - cy)];

  // The crop's corners mapped back through the inverse orientation bound the source region.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of [[cx, cy], [cx + cw, cy], [cx, cy + ch], [cx + cw, cy + ch]]) {
    const rx = px - ow / 2;
    const ry = py - oh / 2;
    const u = (cos * rx + sin * ry) * m + sourceWidth / 2;
    const v = -sin * rx + cos * ry + sourceHeight / 2;
    minX = Math.min(minX, u);
    maxX = Math.max(maxX, u);
    minY = Math.min(minY, v);
    maxY = Math.max(maxY, v);
  }
  return { matrix, source: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
}

/**
 * Draws an image cover-cropped to the panel and returns it as RGBA. The alpha byte is
 * forced to 0: the cooler mangles colours when it is anything else.
 */
export async function encodeKrakenFrame(
  source: CanvasImageSource,
  width: number,
  height: number,
  sourceWidth: number,
  sourceHeight: number,
  crop?: NormalizedCrop,
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);

  if (crop) {
    // One drawImage of the cropped source region under the orientation transform: no
    // full-size intermediate canvas, which a large photo would push past the browser's canvas limit.
    const plan = krakenCropPlan(crop, sourceWidth, sourceHeight, width, height);
    ctx.setTransform(...plan.matrix);
    const { x, y, w, h } = plan.source;
    ctx.drawImage(source, x, y, w, h, x - sourceWidth / 2, y - sourceHeight / 2, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    const scale = Math.max(width / sourceWidth, height / sourceHeight);
    const drawW = sourceWidth * scale;
    const drawH = sourceHeight * scale;
    ctx.drawImage(source, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
  }

  const { data } = ctx.getImageData(0, 0, width, height);
  const out = new Uint8Array(width * height * 4);
  out.set(data);
  for (let i = 3; i < out.length; i += 4) out[i] = 0;
  return out;
}
