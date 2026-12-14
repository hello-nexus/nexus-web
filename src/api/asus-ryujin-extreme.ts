import { fetchService, isTunnelActive, postServiceFormResult, putService } from './service';

export type RyujinRotation = 0 | 90 | 180;
export type RyujinSensorCount = 2 | 3 | 4;
export type RyujinTheme = 0 | 1 | 2;
/** The White Edition has no hardware-monitor screen: its non-image mode is the built-in animation, 'default'. */
export type RyujinScreenMode = 'monitor' | 'image' | 'default';
export type RyujinUploadPhase = 'idle' | 'uploading' | 'done' | 'failed';

export interface RyujinDisplayState {
  isConnected: boolean;
  /** Which model the service drives: extreme, white, or ryujin2. */
  model?: 'extreme' | 'white' | 'ryujin2';
  /** The brightness the screen last reported, else the stored setting. */
  brightness: number;
  rotation: number;
  sensorCount: RyujinSensorCount;
  /** Sensor ids per reading position; 3 for Extreme, 4 for Ryujin II. */
  slots: string[];
  availableSensors: string[];
  /** Hardware-monitor theme (0..2) for Ryujin II. */
  theme?: number;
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
  sensorCount?: RyujinSensorCount;
  slots?: string[];
  screenMode?: RyujinScreenMode;
  theme?: RyujinTheme;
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
