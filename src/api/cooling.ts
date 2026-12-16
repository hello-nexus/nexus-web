// Cooling API wrapper - authenticated fetch/post to the local service.

import { authFetchWithStatus, fetchService, postService, putService, deleteService } from './service';
import { exportPresetFile, importPresetFile } from './presetTransfer';
import { type DeviceGroup } from '../lib/deviceGroups';

// ── Types ──

/** Device the fan is marked as cooling. Drives the fan card's header icon
 *  (Fan / Cpu / Gpu). "none" is a plain, unmarked fan. */
export type FanRole = 'none' | 'cpu' | 'gpu';

export interface FanChannel {
  /** The hardware name a rename replaced. Set only on a renamed channel. */
  originalName?: string;
  /** The hardware name the group header's rename replaced. Set only when renamed. */
  originalDeviceName?: string;
  id: string;
  name: string;
  dutyPercent: number;
  rpm: number;
  mode: string; // "Auto" | "Manual" | "Curve"
  kind?: string; // "Fan" | "Pump" - hardware channel type reported by the service
  pinned?: boolean; // skipped by the global preset buttons; still settable from the mode dropdown
  controlled?: boolean; // false = Nexus drives no duty onto this channel and no preset reclaims it; undefined means controlled
  readOnly?: boolean; // telemetry-only channel: header readout, no duty bar / mode control
  rpmUnavailable?: boolean; // duty is controllable but RPM cannot be read (SLV3 wireless chain that does not enumerate its fans; MiniHub, whose tach bytes never track the fans)
  /** Why the driver refuses Nexus's writes right now ('amd-auto-tuning'); absent while writes land. */
  controlBlocked?: string | null;
  minRpm?: number | null;
  maxRpm?: number | null;
  minDuty?: number | null;
  classification?: string | null; // "Controllable" | "Fixed" | "Stalling" | "Unresponsive"
  calibrated?: boolean;
  role?: FanRole;
  /** Enumerated from a GPU hardware node. Motherboard-header fans are the deviceId-less channels where this is false. */
  isGpu?: boolean;
  /** Channel of an all-in-one liquid cooler, read from the hardware. AIO channels are pinned by default. */
  isAio?: boolean;
  /** Duty points added to whatever drives this fan, in [-100,100]. 0 when it has none. */
  offset?: number;
  seriesId?: string; // sanitized id; "fan:" + seriesId is the monitoring series id
  // ── Owning-device metadata.
  // Set for a channel on a USB hub like NP50 and for a GPU fan; null for a
  // motherboard header. Drives device-grouped rendering on the cooling page.
  deviceId?: string | null;     // e.g. "np50:1A2B3C" or a GPU's "/gpu-nvidia/0"
  // Product name from the service (e.g. "HYTE NP50" or "NVIDIA GeForce RTX 3070").
  // Same for every channel on a device; used as the device-group header label on
  // the cooling page. On a motherboard header it is null until the board's block
  // is renamed; that block falls back to system specs, never to
  // originalDeviceName.
  deviceName?: string | null;
  portLabel?: string | null;    // e.g. "Port 1" | "Legacy 4-pin"
  fanModel?: string | null;     // e.g. "LS30" | "LS10" | "FP12"
  orientation?: string | null;  // "Back" | "Down" | "Up" | "Front"
}

/**
 * Calibration read no tach signal on this fan at any duty, and it reports no
 * RPM now. That proves nothing about control (a splitter or a tach-less fan
 * still obeys PWM), so it labels the readout and nothing else. Live RPM wins
 * over a stale classification.
 */
export const isFanUnresponsive = (c: FanChannel): boolean =>
  c.classification === 'Unresponsive' && (c.rpm ?? 0) <= 0;

export interface FanCalibrationPoint {
  duty: number;
  rpm: number;
}

export interface FanCalibration {
  fanId: string;
  classification: string;
  minRpm: number;
  maxRpm: number;
  minDuty: number;
  curve: FanCalibrationPoint[];
  calibratedAtUnixMs: number;
}

export interface TemperatureSource {
  id: string;
  name: string;
  category: string; // "CPU" | "GPU" | "Motherboard" | "Storage"
  value: number;
}

export interface CoolingComponent {
  id: string;
  name: string;
  type: string;
  devices: Array<{
    id: string;
    name: string;
    type: string;
    speed: number | null;
    rpm: number | null;
    temperature: number | null;
    pwm: number | null;
  }>;
}

export interface FanProfile {
  name: string;
  description: string;
}

export interface CurvePoint {
  temp: number;
  speed: number;
}

// ── API responses ──

interface FanChannelsResponse {
  channels: FanChannel[];
  /** User-made fan groups, in display order. Absent on older services. */
  groups?: DeviceGroup[];
}

interface TemperatureSourcesResponse {
  sources: TemperatureSource[];
}

/** One curve as the service stores and returns it. */
export interface WireCurve {
  id: string;
  name: string;
  type: string;
  input: { id: string; type: string; device: string };
  outputs: Array<{ id: string; type: string }>;
  flat?: { speed: number } | null;
  linear?: {
    responseTime: number;
    minTemp: number;
    maxTemp: number;
    minSpeed: number;
    maxSpeed: number;
  } | null;
  graph?: {
    responseTime: number;
    speedModifier: number;
    points: CurvePoint[];
  } | null;
  mixed?: {
    responseTime: number;
    curveIds: string[];
    fn: string;
  } | null;
  trigger?: {
    responseTime: number;
    idleTemp: number;
    loadTemp: number;
    idleSpeed: number;
    loadSpeed: number;
  } | null;
  sync?: {
    sourceChannelId: string;
    offset: number;
    proportional: boolean;
  } | null;
  auto?: {
    responseTime: number;
    idleTemp: number;
    loadTemp: number;
    minSpeed: number;
    maxSpeed: number;
    step: number;
    deadband: number;
  } | null;
  preset?: 'silent' | 'balanced' | 'turbo' | 'max' | null;
  /** For preset curves only: true when the curve's Type + Linear params
   *  still match the service's PresetDefaults. Drives the Reset button's
   *  enabled state. Null for user curves. */
  isDefault?: boolean | null;
}

export interface CurvesResponse {
  globalSpeedModifier: number;
  curves: WireCurve[];
}

interface ProfilesResponse {
  profiles: FanProfile[];
  active: string;
}

// ── REST wrappers ──

export const fetchCurves = () =>
  fetchService<CurvesResponse>('/cooling/curves');

export const fetchFanChannels = () =>
  fetchService<FanChannelsResponse>('/cooling/fans');

/** Whole-list replace; the page owns group order and membership. */
export const saveFanGroups = (groups: DeviceGroup[]) =>
  putService<{ groups: DeviceGroup[] }>('/cooling/fan-groups', { groups });

export const fetchTemperatureSources = () =>
  fetchService<TemperatureSourcesResponse>('/cooling/sources');

export const fetchProfiles = () =>
  fetchService<ProfilesResponse>('/cooling/profiles');

/** What a non-user fan write is: a seed taking a fan from BIOS to `target`, or an undo replay. */
export type FanSpeedIntent =
  | { source: 'seed'; target: 'manual' | 'curve' }
  | { source: 'undo' };

export const setFanSpeed = (id: string, speed: number, intent?: FanSpeedIntent, signal?: AbortSignal) =>
  postService(`/cooling/fan/${encodeURIComponent(id)}/speed`, { speed, ...intent }, signal);

export const releaseFanAuto = (id: string) =>
  postService(`/cooling/fan/${encodeURIComponent(id)}/auto`, {});

/** `source` marks an automatic apply ("exit-off", "undo"); omitted = a user pick. */
export const applyProfile = (name: string, source?: 'exit-off' | 'undo') =>
  postService(`/cooling/profile/${encodeURIComponent(name)}${source ? `?source=${source}` : ''}`, {});

export const resetPresetCurve = (name: string) =>
  postService(`/cooling/profile/${encodeURIComponent(name)}/reset`, {});

export const renameFan = (id: string, name: string) =>
  postService(`/cooling/fan/${encodeURIComponent(id)}/name`, { name });

export const setFanPin = (id: string, pinned: boolean) =>
  postService(`/cooling/fan/${encodeURIComponent(id)}/pin`, { pinned });

export const setFanControlled = (id: string, controlled: boolean) =>
  postService(`/cooling/fan/${encodeURIComponent(id)}/controlled`, { controlled });

/** Same write as setFanControlled, keeping the status: 409 means the Cooling feature is off. `unmute` also clears the fan's legacy monitoring mute when switching on. */
export async function setFanControlledWithStatus(id: string, controlled: boolean, unmute = false): Promise<{ ok: boolean; status: number }> {
  const { response, status } = await authFetchWithStatus(`/cooling/fan/${encodeURIComponent(id)}/controlled`, { method: 'POST', body: unmute ? { controlled, unmute } : { controlled } });
  return { ok: !!response?.ok, status };
}

export const setFanRole = (id: string, role: FanRole) =>
  postService(`/cooling/fan/${encodeURIComponent(id)}/role`, { role });

/** Shifts this fan off whatever drives it. 0 removes the offset. */
export const setFanOffset = (id: string, offset: number) =>
  postService(`/cooling/fan/${encodeURIComponent(id)}/offset`, { offset });

export const saveCurves = (body: {
  globalSpeedModifier: number;
  curves: WireCurve[];
}) => postService('/cooling/curves/set', body);

export const startCalibration = (fanIds: string[]) =>
  postService<{ sessionId: string; error: boolean; msg: string }>('/cooling/calibrate', { fanIds });

/** The last run's results. Each live fan's stored calibration arrives on its
 *  channel from /cooling/fans instead. */
export const fetchCalibrationResults = () =>
  fetchService<{ calibrations: FanCalibration[] }>('/cooling/calibration/results');

// ----- User-saved cooling presets -----

/** A saved cooling configuration. `mode` is the built-in mode it restores. */
export interface CoolingPreset {
  id: string;
  name: string;
  mode: CoolingPresetMode;
}

export type CoolingPresetMode = 'off' | 'silent' | 'balanced' | 'turbo' | 'custom';

export interface CoolingPresetsResponse {
  presets: CoolingPreset[];
  /** Null when no preset is loaded. */
  activeId: string | null;
}

export const fetchCoolingPresets = () =>
  fetchService<CoolingPresetsResponse>('/cooling/presets');

/** `preset` is null on the error paths (blank name, cap reached). */
export const createCoolingPreset = (name: string, fresh?: boolean) =>
  postService<{ preset: CoolingPreset | null; activeId: string | null; error: boolean; msg: string }>(
    '/cooling/presets', fresh ? { name, fresh: true } : { name });

/** saveCurrent re-captures the live configuration into the preset. */
export const updateCoolingPreset = (id: string, body: { name?: string; saveCurrent?: boolean }) =>
  putService('/cooling/presets/' + encodeURIComponent(id), body);

export const deleteCoolingPreset = (id: string) =>
  deleteService<{ activeId: string | null }>('/cooling/presets/' + encodeURIComponent(id));

export const setActiveCoolingPreset = (id: string | null) =>
  putService('/cooling/presets/active', { id });

export const activateCoolingPreset = (id: string) =>
  postService('/cooling/presets/' + encodeURIComponent(id) + '/activate', {});

export const exportCoolingPreset = (id: string, name: string) =>
  exportPresetFile('/cooling/presets/' + encodeURIComponent(id) + '/export', name);

export const importCoolingPreset = (file: File) =>
  importPresetFile<{ preset: CoolingPreset | null; activeId: string | null }>('/cooling/presets/import', file);

// ----- CPU thermal guard + auto-heal -----

export type GuardState = 'inactive' | 'off' | 'normal' | 'floor' | 'tripped' | 'escalated';
export type GuardLimitSource = 'hardware' | 'spec' | 'default';
/** The effective source can also be the user's own override. */
export type GuardEffectiveLimitSource = GuardLimitSource | 'user';
export type GuardTripReason = 'limit' | 'cooling-loss';

export interface GuardLastTrip {
  atUtcMs: number;
  peakC: number;
  reason: GuardTripReason;
  escalated: boolean;
  /** Null while the trip is still active. */
  endedAtUtcMs?: number | null;
  /** The user dismissed the ended trip, so the Diagnostics notice is gone. */
  acknowledged?: boolean;
}

export interface HealChannel {
  id: string;
  name: string;
  hazard: string;
}

export interface HealState {
  undoAvailable: boolean;
  healedAtUtcMs: number | null;
  channels: HealChannel[];
}

export type GuardGpuState = 'inactive' | 'normal' | 'handedBack' | 'forced';

export interface GuardGpu {
  id: string;
  name: string;
  tempC: number | null;
  limitC?: number | null;
  limitSource?: GuardLimitSource | null;
  state: GuardGpuState;
}

export interface GuardResponse {
  state: GuardState;
  /** The switch's value; `state` can lag a tick behind a toggle. Absent on an older service. */
  enabled?: boolean;
  guardTempC: number | null;
  /** Effective limit; omitted while the guard is off. */
  limitC?: number | null;
  limitSource?: GuardEffectiveLimitSource | null;
  /** What the service found for the CPU, before any user override. */
  detectedLimitC?: number | null;
  detectedLimitSource?: GuardLimitSource | null;
  limitOverrideC?: number | null;
  sinceUtcMs: number | null;
  /** The guard is driving fans but one with a tach stays at 0 RPM or writes are not landing. */
  fansNotResponding?: boolean;
  lastTrip: GuardLastTrip | null;
  heal: HealState;
  /** The engine watchdog latched cooling mode (all fans at full speed). */
  watchdogLatched?: boolean;
  /** The latch clears itself after steady ticks. False, or absent on an older service whose latch never clears itself: only a restart or a guard off/on clears it. */
  watchdogResumes?: boolean;
  /** Full speed can be ended now and the saved curves resumed; absent on an older service. */
  restoreAvailable?: boolean;
  /** Whether fans that can stop while the CPU is hot are flagged; absent on an older service (treat as on). */
  lintWarnings?: boolean;
  /** Critical hazards in the saved config; empty while warnings are off. Absent on an older service. */
  hazards?: CurveHazard[];
  gpus?: GuardGpu[];
}

export interface CurveHazard {
  channelId: string;
  channelName: string;
  kind: string;
  rootId: string | null;
  rootName: string | null;
}

export const fetchGuard = () => fetchService<GuardResponse>('/cooling/guard');

/** Partial update; an override sent while the detected source is hardware comes back as an error envelope. */
export const setGuardConfig = (body: {
  enabled?: boolean; limitOverrideC?: number; clearLimitOverride?: boolean; lintWarnings?: boolean;
}) =>
  postService<GuardResponse>('/cooling/guard/config', body);


/** Dismisses an ended trip's Diagnostics notice; answers with the guard, or error true while the trip is still active. */
export const acknowledgeGuardTrip = () =>
  postService<GuardResponse & { error?: boolean; msg?: string }>('/cooling/guard/trip/acknowledge', {});

/** Ends full speed and resumes the saved curves; answers with the guard, or error true when the service refused. */
export const restoreGuardCurves = () =>
  postService<GuardResponse & { error?: boolean; msg?: string }>('/cooling/guard/restore', {});

export const undoHeal = () => postService<HealState>('/cooling/heal/undo', {});

/** Accepts the heal for good: the service drops the undo snapshot and answers with undoAvailable false. */
export const keepHeal = () => postService<HealState>('/cooling/heal/keep', {});
