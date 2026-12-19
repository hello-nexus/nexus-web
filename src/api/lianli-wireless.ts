import { fetchService, postService, postServiceFormResult, putService, deleteService, resolveHttp, type ServiceRefusal } from './service';
import { getTokenSync } from './auth';
import { serializeCrop, type NormalizedCrop } from '../components/common/MediaCropper/mediaCrop';

export interface LianLiWirelessFan {
  mac: string;
  /** Bound master MAC, or empty when unbound. */
  masterMac: string;
  boundToUs: boolean;
  /** A live LCD Flex chain on this PC's radio, the ones with built-in wireless themes. */
  flexLcdEligible?: boolean;
  /** Bound LCD Flex chain regardless of a stale blip. */
  flexLcdChain?: boolean;
  channel: number;
  /** rx_type slot (1..14); 0 or 0xFE means unbound. */
  slot: number;
  devType: number;
  /** Fan subtype: 24 SLV3-LCD, 20-23 SLV3-LED, 36-39 SL-Infinity. */
  fanType: number;
  fanCount: number;
  rpm: number[];
  pwm: number[];
  /** Chain RF firmware version; 0 or absent when not reported. */
  firmwareVersion?: number;
  /** The chain's ARGB sync cable to a motherboard header is plugged in. */
  argbCableConnected?: boolean;
  /** The chain is playing its motherboard ARGB input. */
  playingMotherboardArgb?: boolean;
  /** The chain's PWM cable to a motherboard fan header is plugged in. */
  pwmCableConnected?: boolean;
  /** A HydroShift II that is also on USB, whose screen has its own panel page. */
  usbConnected?: boolean;
  /** A HydroShift II is on USB with its radio MAC unread (Nexus Control off for it), so this unit may be that one. */
  usbPresent?: boolean;
  /** Wired Flex units only: "tlFlex", "slInfFlex" or "p28v2" (no screen, no stored effects). */
  family?: string;
  /** Wired LCD Flex units only: serial of the paired screen, empty when none. */
  screenSerial?: string;
  /** Wired LCD Flex units only: the screen is mid restart. */
  lcdRestarting?: boolean;
  /** Wired LCD Flex units only: bound to a wireless master elsewhere, so Nexus lighting and cooling are off. */
  receiverBound?: boolean;
  /** Wired LCD Flex units only: screen firmware, empty until read. */
  lcdFirmware?: string;
  /** Wired LCD Flex units only: position in the light sequence. */
  sortIndex?: number;
  /** Wired LCD Flex units only: the service's name for the unit, shared by Cooling, Lighting and Screens. */
  name?: string;
  /** Wired LCD Flex units only: the unit is flashing for Identify. */
  identifying?: boolean;
  /** A Flex unit that the wired LCD Flex page owns, so it is not offered for RF binding here. */
  wiredOwned?: boolean;
  /** The user's bind or unbind the service has sent and the chain's record has not echoed yet; absent or empty otherwise. */
  pending?: 'binding' | 'unbinding' | '';
  /** A Flex unit plugged in over USB and bound to this PC's radio, which drives its lighting and fan speed. */
  radioDrivesUsb?: boolean;
  /** Wired LCD Flex units only: bound to this PC's radio. */
  radioBound?: boolean;
}

/** Why the link is down, for the device page. Absent on a service older than the field. */
export type LianLiWirelessLinkStatus =
  | 'ok'
  | 'unknown'
  | 'none'
  | 'txMissing'
  | 'rxMissing'
  | 'busy'
  | 'openFailed'
  | 'noResponse';

export interface LianLiWirelessState {
  isConnected: boolean;
  linkStatus?: LianLiWirelessLinkStatus;
  /** Vendor app the service found running while the open was refused; set only when busy. */
  busyHolder?: string;
  masterMac: string;
  channel: number;
  txFirmwareVersion: number;
  /** Re-bind owned chains that drop or get bound elsewhere. Absent on an older service, which has no lock. */
  lockBoundDevices?: boolean;
  fans: LianLiWirelessFan[];
}

/** What the Devices, Cooling and Lighting tabs read: the wireless state, or the subset a wired unit reports. */
export type LianLiFansState = Pick<LianLiWirelessState, 'isConnected' | 'fans'> & Partial<LianLiWirelessState>;

export function getLianLiWirelessState(): Promise<LianLiWirelessState | null> {
  return fetchService<LianLiWirelessState>('/devices/lianli-wireless/state');
}

interface OkResponse {
  error?: boolean;
  msg?: string;
}

function isOk(r: OkResponse | null): boolean {
  return !!r && r.error !== true;
}

/** True when the service accepted the bind, the service's refusal reason when it gave one, false when the call failed without a reason. */
export async function bindLianLiWirelessFan(mac: string): Promise<boolean | string> {
  const reply = await postService<OkResponse>('/devices/lianli-wireless/bind', { mac });
  if (isOk(reply)) return true;
  return typeof reply?.msg === 'string' && reply.msg !== '' ? reply.msg : false;
}

export async function unbindLianLiWirelessFan(mac: string): Promise<boolean> {
  return isOk(await postService<OkResponse>('/devices/lianli-wireless/unbind', { mac }));
}

export async function setLianLiWirelessLockBound(enabled: boolean): Promise<boolean> {
  return isOk(await putService<OkResponse>('/devices/lianli-wireless/lock', { enabled }));
}

export async function identifyLianLiWirelessFan(mac: string): Promise<boolean> {
  return isOk(await postService<OkResponse>('/devices/lianli-wireless/identify', { mac }));
}

export interface LianLiWirelessLightingEffect {
  key: string;
  hasSpeed: boolean;
  hasDirection: boolean;
  colorsMin: number;
  colorsMax: number;
  /** Has a variant that runs across every fan of the chain. Absent on an older service. */
  mergeable?: boolean;
  /** Palette the effect plays when no colors are chosen, as #RRGGBB. Absent on a service that has none. */
  defaultColors?: string[];
}

export interface LianLiWirelessLane {
  mode: string;
  direction: number;
  /** "#RRGGBB" */
  color: string;
}

/** A bound wireless chain that can play an uploaded animation: a Strimer cable or a fan chain. */
export interface LianLiWirelessChainLighting {
  mac: string;
  /** Wired Flex chains only: "tlFlex", "slInfFlex" or "p28v2". */
  family?: string;
  kind: 'strimer' | 'fans';
  devType: number;
  /** Strimer model name; empty for a fan chain, which is named from fanType. */
  model: string;
  fanType: number;
  fanCount: number;
  lanes: number;
  ledsPerLane: number;
  /** Animations this chain plays on its own, in display order. */
  modes: LianLiWirelessLightingEffect[];
  supportsPerLane: boolean;
  /** 'custom' streams the Lighting page's effects; 'perLane' plays one effect per lane; otherwise an effect key. */
  mode: string;
  /** The animation the device plays when the Lighting page is not driving it. */
  effectMode?: string;
  /** 0 slowest .. 4 fastest */
  speed: number;
  direction: number;
  /** 0 off .. 4 full */
  brightness: number;
  colors: string[];
  /** A mergeable effect runs across every fan of the chain. Absent on an older service. */
  merge?: boolean;
  laneSettings: LianLiWirelessLane[];
  /** Saved choice to play the motherboard ARGB header; null when never chosen, absent on an older service. */
  motherboardArgb?: boolean | null;
  /** The chain reports its ARGB sync cable plugged in. */
  argbCableConnected?: boolean;
  /** The chain reports it is playing its motherboard input. */
  playingMotherboardArgb?: boolean;
  /** Wired LCD Flex only: the fan has zones that can each play their own effect (mode 'perZone'). */
  supportsZones?: boolean;
  zones?: LianLiFlexZone[];
  /** Wired TL Flex only: the two halves are exchanged. Null or absent when the fan has no such switch. */
  upDownSwap?: boolean | null;
  /** Wired LCD Flex only: position in the light sequence. */
  sortIndex?: number;
}

/** One independently lit part of a wired LCD Flex fan, with its own effect. */
export interface LianLiFlexZone {
  id: 'up' | 'down' | 'center' | 'inner' | 'outer';
  ledCount: number;
  mode: string;
  speed: number;
  direction: number;
  brightness: number;
  colors: string[];
}

export interface LianLiWirelessLighting {
  /** The unit whose look a merged group plays, as the service decided; null when no unit leads. Absent on an older service. */
  mergeLeaderMac?: string | null;
  laneModes: string[];
  chains: LianLiWirelessChainLighting[];
}

export type LianLiFlexZonePatch = Partial<Omit<LianLiFlexZone, 'ledCount'>> & Pick<LianLiFlexZone, 'id'>;

export type LianLiWirelessChainPatch = Partial<Pick<LianLiWirelessChainLighting,
  'mode' | 'effectMode' | 'speed' | 'direction' | 'brightness' | 'colors' | 'merge' | 'laneSettings' | 'motherboardArgb'
  | 'upDownSwap' | 'sortIndex'>> & { zones?: LianLiFlexZonePatch[] };

/** The lighting endpoints of one Lian Li fan family; the Lighting tab is written against this. */
export interface LianLiChainLightingApi {
  get: () => Promise<LianLiWirelessLighting | null>;
  set: (mac: string, patch: LianLiWirelessChainPatch) => Promise<boolean>;
  /** Wired LCD Flex only: restores the default look of one fan. */
  reset?: (mac: string) => Promise<boolean>;
}

export function getLianLiWirelessLighting(): Promise<LianLiWirelessLighting | null> {
  return fetchService<LianLiWirelessLighting>('/devices/lianli-wireless/lighting');
}

export async function setLianLiWirelessChainLighting(mac: string, patch: LianLiWirelessChainPatch): Promise<boolean> {
  return isOk(await putService<OkResponse>(`/devices/lianli-wireless/lighting/${encodeURIComponent(mac)}`, patch));
}

/** What a HydroShift II's screen shows while Nexus drives its pump. */
export interface LianLiAioScreen {
  /** Backlight, percent. */
  brightness: number;
  theme: number;
  /** Built-in themes the AIO offers, numbered from 0. */
  themeCount: number;
  labelColor: string;
  valueColor: string;
  unitColor: string;
  showCpuTemp: boolean;
  showCpuLoad: boolean;
  showGpuTemp: boolean;
  showGpuLoad: boolean;
  showFanSpeed: boolean;
  /** Seconds each shown reading stays up before the screen moves to the next. */
  loopInterval: number;
  /** Nexus widgets own the glass (USB stream); off shows the AIO's own theme and readings. Absent from a service older than the switch, which always streams. */
  nexusWidgets?: boolean;
  /** Absent/null = on. */
  sleepWhenLocked?: boolean | null;
}

export type LianLiAioScreenPatch = Partial<Omit<LianLiAioScreen, 'themeCount'>>;

export function getLianLiAioScreen(mac: string): Promise<LianLiAioScreen | null> {
  return fetchService<LianLiAioScreen>(`/devices/lianli-wireless/aio-screen/${encodeURIComponent(mac)}`);
}

export async function setLianLiAioScreen(mac: string, patch: LianLiAioScreenPatch): Promise<boolean> {
  return isOk(await putService<OkResponse>(`/devices/lianli-wireless/aio-screen/${encodeURIComponent(mac)}`, patch));
}

export interface LianLiFlexLcdTheme {
  index: number;
  /** Editable colors of the theme: 5 = two graph and three text colors, 4 = one graph and three text, 3 = text only, 0 = none. */
  colorCount: number;
  defaults: string[];
}

export interface LianLiFlexLcdFan {
  theme: number;
  /** Index into the 25 data sources of L-Connect's wireless themes. */
  source: number;
  /** One "#RRGGBB" per editable color of the theme; null for the theme's defaults. */
  colors: string[] | null;
}

export interface LianLiFlexLcdChain {
  mac: string;
  /** TL chains only. */
  upDownSwap?: boolean | null;
  family: 'tlFlex' | 'slInfFlex' | 'p28v2';
  fanCount: number;
  enabled: boolean;
  brightness: number;
  rotation: number;
  fans: LianLiFlexLcdFan[];
}

export interface LianLiFlexLcd {
  sourceCount: number;
  themes: LianLiFlexLcdTheme[];
  chains: LianLiFlexLcdChain[];
}

export interface LianLiFlexLcdPatch {
  upDownSwap?: boolean;
  enabled?: boolean;
  brightness?: number;
  rotation?: number;
  fans?: { index: number; theme?: number; source?: number; colors?: string[] }[];
}

/** TL / SL-INF LCD Flex fans on this PC's radio and their built-in wireless themes. */
export function getLianLiFlexLcd(): Promise<LianLiFlexLcd | null> {
  return fetchService<LianLiFlexLcd>('/devices/lianli-wireless/flex-lcd');
}

export async function setLianLiFlexLcd(mac: string, patch: LianLiFlexLcdPatch): Promise<boolean> {
  return isOk(await putService<OkResponse>(`/devices/lianli-wireless/flex-lcd/${encodeURIComponent(mac)}`, patch));
}

export type LianLiWirelessScreenContentType =
  | 'off' | 'image' | 'gif' | 'video' | 'sensor' | 'clock' | 'animation';

export type LianLiWirelessSensorSource =
  'cpuLoad' | 'cpuTemp' | 'gpuLoad' | 'gpuTemp' | 'memoryUsage' | 'vramUsage' | 'fanRpm';
export type LianLiWirelessSensorStyle = 'ring' | 'bar';
export type LianLiWirelessClockFace = 'digital' | 'digitalMinimal' | 'analogClassic' | 'analogMinimal';
export type LianLiWirelessAnimationId = 'pulse' | 'spectrum' | 'spin';
export type LianLiWirelessTempUnit = 'c' | 'f';

export interface LianLiWirelessScreen {
  serial: string;
  position: number;
  /** User-chosen list position (0-based); -1 or absent when not set. The service already sorts by it. */
  order?: number;
  width: number;
  height: number;
  brightness: number;
  /** Quarter-turns clockwise: 0, 1, 2 or 3 (0/90/180/270 degrees). */
  rotation: number;
  contentType: LianLiWirelessScreenContentType;
  mediaId?: string;
  /** Set when contentType is "sensor". */
  sensorSource?: LianLiWirelessSensorSource;
  /** Set when contentType is "sensor". */
  sensorStyle?: LianLiWirelessSensorStyle;
  /** Set when contentType is "clock". */
  clockFace?: LianLiWirelessClockFace;
  /** Set when contentType is "animation". */
  animationId?: LianLiWirelessAnimationId;
  /** Accent hex color "#RRGGBB": gauge fill, clock hands/digits, animation primary color. */
  colorA?: string;
  /** Secondary hex color "#RRGGBB": gauge/clock text color, animation secondary color. */
  colorB?: string;
  /** Display unit for a temperature sensor source. */
  tempUnit?: LianLiWirelessTempUnit;
  /** Clip frame rate cap in fps the screen plays under; 0 = Off. Absent on an older service. */
  fpsCap?: number;
  /** Absent/null = on. */
  sleepWhenLocked?: boolean | null;
  /**
   * Panel record id while `nexusPanel` is on and its record exists, usually a few seconds
   * after switching; null or absent otherwise.
   */
  panelDeviceId?: string | null;
  /** The screen is a Nexus panel; `contentType` is what it shows while this is off. */
  nexusPanel?: boolean;
  /** Uni Fan TL only: the screen's port and fan, e.g. "#1.2"; empty when unknown. */
  label?: string;
}

export interface LianLiWirelessScreenContentExtra {
  sensorSource?: LianLiWirelessSensorSource;
  sensorStyle?: LianLiWirelessSensorStyle;
  clockFace?: LianLiWirelessClockFace;
  animationId?: LianLiWirelessAnimationId;
  colorA?: string;
  colorB?: string;
  tempUnit?: LianLiWirelessTempUnit;
}

export async function getLianLiWirelessScreens(): Promise<LianLiWirelessScreen[] | null> {
  const r = await fetchService<{ screens: LianLiWirelessScreen[] }>('/devices/lianli-wireless/screens');
  return r?.screens ?? null;
}

export async function setLianLiWirelessScreenSettings(
  serial: string,
  settings: LianLiScreenSettingsPatch,
): Promise<boolean> {
  return isOk(await postService<OkResponse>('/devices/lianli-wireless/screen/settings', { serial, ...settings }));
}

/** Persists the screen list order (serials in the wanted order) so tile numbering matches the physical fans. */
export async function setLianLiWirelessScreenOrder(serials: string[]): Promise<boolean> {
  return isOk(await postService<OkResponse>('/devices/lianli-wireless/screens/order', { serials }));
}

export async function setLianLiWirelessScreenContent(
  serial: string,
  contentType: LianLiWirelessScreenContentType,
  mediaId?: string,
  extra?: LianLiWirelessScreenContentExtra,
): Promise<boolean> {
  return isOk(await postService<OkResponse>('/devices/lianli-wireless/screen/content', {
    serial,
    contentType,
    ...(mediaId ? { mediaId } : {}),
    ...(extra ?? {}),
  }));
}

export interface LianLiScreenSettingsPatch {
  brightness?: number;
  rotation?: number;
  sleepWhenLocked?: boolean;
  nexusPanel?: boolean;
  /** Clip frame rate cap in fps; 0 = Off, the clip plays at its own rate. */
  fpsCap?: number;
}

/** The screen endpoints of one Lian Li fan LCD family; the Screens tab is written against this. */
export interface LianLiScreenApi {
  getScreens: () => Promise<LianLiWirelessScreen[] | null>;
  setSettings: (serial: string, settings: LianLiScreenSettingsPatch) => Promise<boolean>;
  setOrder: (serials: string[]) => Promise<boolean>;
  setContent: (
    serial: string,
    contentType: LianLiWirelessScreenContentType,
    mediaId?: string,
    extra?: LianLiWirelessScreenContentExtra,
  ) => Promise<boolean>;
}

export type LianLiWirelessMediaKind = 'image' | 'gif' | 'video';

export interface LianLiWirelessMediaItem {
  id: string;
  name: string;
  kind: LianLiWirelessMediaKind;
  /** Absolute, token-carrying first-frame URL for an <img> src (see below). */
  thumb: string;
}

// <img> loads can't send a Bearer header, so the authenticated thumbnail URL
// carries the session token as a query param (server's ExtractBearerOrQueryToken
// accepts ?token=), same scheme as tryxMediaFileUrl.
function mediaThumbUrl(id: string): string {
  const base = resolveHttp(`/devices/lianli-wireless/media/${encodeURIComponent(id)}/thumb`);
  const t = getTokenSync();
  return t ? `${base}?token=${encodeURIComponent(t)}` : base;
}

interface MediaListItem {
  id: string;
  name: string;
  kind: LianLiWirelessMediaKind;
}

export async function getLianLiWirelessMedia(): Promise<LianLiWirelessMediaItem[]> {
  const r = await fetchService<{ items: MediaListItem[] }>('/devices/lianli-wireless/media');
  return (r?.items ?? []).map(it => ({ ...it, thumb: mediaThumbUrl(it.id) }));
}

// LCD screens are a fixed 400x400 square; every upload is cropped to that
// aspect before it reaches the service, mirroring uploadTryxMedia's
// crop-before-upload flow (src/api/tryx.ts).
export const LIANLI_WIRELESS_MEDIA_WIDTH = 400;
export const LIANLI_WIRELESS_MEDIA_HEIGHT = 400;

interface MediaImportResponse extends OkResponse {
  mediaId?: string;
  name?: string;
  kind?: LianLiWirelessMediaKind;
}

export async function importLianLiWirelessMedia(
  file: File,
  crop: NormalizedCrop,
): Promise<LianLiWirelessMediaItem | ServiceRefusal | null> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('crop', serializeCrop(crop));
  form.append('targetWidth', String(LIANLI_WIRELESS_MEDIA_WIDTH));
  form.append('targetHeight', String(LIANLI_WIRELESS_MEDIA_HEIGHT));
  const r = await postServiceFormResult<MediaImportResponse & { error: boolean; msg: string }>('/devices/lianli-wireless/media/import', form);
  if (!r) return null;
  // A refusal carries the service's own message; an answer with no media id is one too.
  if (r.error || !('mediaId' in r) || !r.mediaId) return { error: true, msg: r.msg ?? '' };
  return { id: r.mediaId, name: r.name ?? file.name, kind: r.kind ?? 'image', thumb: mediaThumbUrl(r.mediaId) };
}

export async function deleteLianLiWirelessMedia(id: string): Promise<boolean> {
  return isOk(await deleteService<OkResponse>(`/devices/lianli-wireless/media/${encodeURIComponent(id)}`));
}
