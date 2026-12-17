import { fetchService, isTunnelActive, postServiceFormResult, putService } from './service';

export type RyujinRotation = 0 | 90 | 180 | 270;
export type RyujinSensorCount = 2 | 3;
/** The White Edition has no hardware-monitor screen: its non-image mode is the built-in animation, 'default'. */
export type RyujinScreenMode = 'monitor' | 'image' | 'default';
export type RyujinUploadPhase = 'idle' | 'uploading' | 'done' | 'failed';

export interface RyujinDisplayState {
  isConnected: boolean;
  /** Which model the service drives: extreme (readings, rotation), white (stored GIF, brightness), ryujin2 (cooling only), or strix-lc3 (stored JPEG/GIF, brightness, rotation). */
  model?: 'extreme' | 'white' | 'ryujin2' | 'strix-lc3';
  /** The brightness the screen last reported, else the stored setting. */
  brightness: number;
  /** Null when a connected STRIX LC III shows an unknown angle, or one the page does not offer. */
  rotation: number | null;
  /** STRIX LC III "Screen off during sleep"; false on every other model. */
  screenOffDuringSleep: boolean;
  sensorCount: RyujinSensorCount;
  /** Sensor ids per reading position; the unused third slot is still sent. */
  slots: string[];
  availableSensors: string[];
  screenMode: RyujinScreenMode;
  /** File name of the picked picture or GIF; empty when none. */
  mediaName: string;
  /** True once the cooler holds the picked file. */
  mediaHeld: boolean;
  uploadState: RyujinUploadPhase;
  uploadSent: number;
  uploadTotal: number;
  /** The service's reason when uploadState is failed. */
  uploadMessage: string;
  /** Why an upload failed: failed, controlOff, bulkUnavailable or bulkInUse; empty otherwise. */
  uploadReason: string;
}

export interface RyujinDisplayPatch {
  brightness?: number;
  rotation?: RyujinRotation;
  screenOffDuringSleep?: boolean;
  sensorCount?: RyujinSensorCount;
  slots?: string[];
  screenMode?: RyujinScreenMode;
}

/** The message the service gives when a pick is refused because no cooler is attached. */
export const RYUJIN_NO_COOLER = 'noCooler';

export const RYUJIN_MIN_BRIGHTNESS = 10;
export const RYUJIN_MAX_BRIGHTNESS = 100;

const DISPLAY = '/devices/asus-ryujin-extreme/display';

export async function getRyujinDisplay(): Promise<RyujinDisplayState | null> {
  const body = await fetchService<RyujinDisplayState>(DISPLAY);
  return body && typeof body.brightness === 'number' ? body : null;
}

/** Resolves true when the service accepted the change. */
export async function setRyujinDisplay(patch: RyujinDisplayPatch): Promise<boolean> {
  const res = await putService<{ error: boolean; msg: string }>(DISPLAY, patch);
  return res !== null && !res.error;
}

/** The picker posts a file, which the remote tunnel cannot carry. */
export function canUploadRyujinMedia(): boolean {
  return !isTunnelActive();
}

/** Converts the file and queues it for upload to the cooler; the service sends it on its next cycle. Null on a transport failure. */
export async function uploadRyujinMedia(file: File): Promise<{ ok: boolean; msg: string } | null> {
  const form = new FormData();
  form.append('file', file, file.name);
  const res = await postServiceFormResult<{ error: boolean; msg: string }>(`${DISPLAY}/media`, form);
  return res === null ? null : { ok: !res.error, msg: res.msg };
}
