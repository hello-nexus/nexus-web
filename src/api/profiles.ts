import { fetchService, postService, putService, deleteService, loopbackFetchInit, resolveHttp, authFetchWithStatus, postServiceBytesWithStatus } from './service';
import { getToken } from './auth';
import { privilegedKinds, type PrivilegedRefusal, type PrivilegedSend } from './presetTransfer';
import type { PanelLayout } from '../panel/types';
import type { PanelGaugeGradientStopDto } from './panel';
import type { UpdateChannel, UpdateMode } from './update';
import type { TempUnit, TimeFormat, NumberFormat, DateFormat } from '../lib/units';
import type { CoolingFlowMode } from '../lib/settings';

export const PROFILE_CATEGORIES = ['lighting', 'cooling', 'panels', 'theme', 'dashboard', 'device'] as const;
export type ProfileCategory = typeof PROFILE_CATEGORIES[number];

export interface ProfileEntry {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

// Shared between install-defaults and the live profile. Mirror of the C#
// POCOs in nexus-service/src/Persistence/SharedSettings.cs.

export interface ThemeSettings {
  language: string;
  themeMode: string;
  accentColor: string;
  // Desktop app's resolved theme ('dark'|'light'), republished on change so
  // synced remote panels follow the desktop OS instead of their own. Optional:
  // older services omit it; '' means not yet published (fall back to themeMode).
  resolvedThemeMode?: string;
  // Dashboard backdrop ('glass'|'gradient'|'flat') and accent policy
  // ('system'|'custom'). '' = unset by any client yet; the client keeps its
  // local default and seeds the server once (see useUiSettings migration).
  backgroundMode?: string;
  accentSource?: string;
  // Last colour picked from the accent palette's custom slot. Separate from
  // accentColor so the slot still shows it after a preset is chosen. '' = the
  // slot has never been used; older services omit the field entirely.
  customAccentColor?: string;
}

export interface MonitoringSettings {
  showMacStatusBarIcon: boolean;
  showWindowsTrayIcon: boolean;
  detailedCollapsed: string[];
  /** Global on/off for the graph's timeline event overlay. */
  eventsEnabled?: boolean;
  /** Global on/off for the graph's FPS overlay line (masked to Frames session ranges). */
  fpsOverlayEnabled?: boolean;
  /** Event kinds the user hid. A kind absent from this list is visible, so
   *  kinds added later default to shown rather than silently invisible. */
  eventKindsHidden?: string[];
  /** Seconds between SMART reads per drive, keyed by LHM identifier ("/hdd/0"). 0 = never. */
  smartPollSeconds?: Record<string, number>;
  /** Seconds between SMART reads for a drive with no explicit entry. */
  smartPollDefaultSeconds?: number;
  /** False: the default governs every drive. True: each drive uses its own entry. */
  smartPollPerDrive?: boolean;
  liveDriveActivity?: boolean;
  /** Days of monitoring history kept on disk. */
  historyRetentionDays?: number;
}

export interface PanelSettings {
  autoLaunch: boolean;
  reserveMonitor: boolean;
  /** Absent on a service that predates the setting. */
  alwaysOnTop?: boolean;
  themeSyncWithDesktop: boolean;
  themeMode: string;
  accentSyncWithDesktop: boolean;
  accentColor?: string;
  backgroundColor?: string;
  backgroundColorLight?: string;
  backgroundMode: string;
  backgroundEffect: string;
  backgroundTemplate: number;
  backgroundOpacity: number;
  widgetOpacity: number;
  widgetLabels: boolean;
  // Profile-scoped desktop dashboard layout. Absent / null when the SPA's
  // built-in default seed applies on first load.
  dashboardLayout?: PanelLayout;
  /** The desktop dashboard's gauge colour stops; absent = the client default. */
  dashboardGaugeGradient?: PanelGaugeGradientStopDto[] | null;
}

// preferences.diagnostics - notifications/component monitoring for
// the Diagnostics Settings tab. Mirrors nexus-service's DiagnosticsSettings
// POCOs verbatim. Optional on Preferences: an older service omits it,
// which the client treats as the contract defaults.
export interface DiagnosticsNotificationPrefs {
  enabled: boolean;
  storageHealth: boolean;
  cooling: boolean;
  memoryTest: boolean;
  systemDevices: boolean;
  gpuThrottle: boolean;
  cooldownMinutes: number;
  /** Master for sensor-alert desktop notifications, independent of `enabled`. */
  sensorAlerts: boolean;
  /** Minimum gap between two toasts for the same sensor rule. */
  sensorCooldownMinutes: number;
}

export interface DiagnosticsComponentPrefs {
  gpu: boolean;
  storage: boolean;
  ram: boolean;
  cooling: boolean;
  system: boolean;
}

export interface DiagnosticsPrefs {
  notifications: DiagnosticsNotificationPrefs;
  components: DiagnosticsComponentPrefs;
  // Health component ids ("storage:<serial>", "cooling:<deviceId>", "gpu:<n>")
  // the user ignores. The service drops them from /diagnostics/health; an
  // older service omits the field.
  ignoredComponents?: string[];
}

export interface DiagnosticsPrefsPatch {
  notifications?: Partial<DiagnosticsNotificationPrefs>;
  components?: Partial<DiagnosticsComponentPrefs>;
  // Replaces the whole list when present.
  ignoredComponents?: string[];
}

export interface CoolingPrefs {
  fanChannelOrder?: string[];
  // Empty string / null = "auto" (let the UI pick the default temperature
  // sensor for that domain). Sent verbatim on save; server treats null as
  // "field omitted, keep current" and empty string as "reset to auto".
  preferredCpuTempSensorId?: string | null;
  preferredGpuTempSensorId?: string | null;
  // Primary GPU by model name. Same null/empty semantics as the temp sensors.
  preferredGpuId?: string | null;
}

export interface UiPrefs {
  showConflictAlerts: boolean;
  // Shut down detected conflicting apps once at service start. Off by default.
  autoKillConflictsAtStartup?: boolean;
  // Catalog ids the user opted OUT of that startup shutdown. Stored as
  // exclusions rather than an allow-list so an app added to the service's
  // catalog later is covered without the client rewriting the list.
  conflictAutoKillExclusions?: string[];
  // Windows notification with an "End task" button when a conflicting app
  // launches while Nexus is running. On by default; a server that predates
  // the field omits it.
  notifyConflictLaunches?: boolean;
  // End every non-whitelisted conflicting app as soon as it launches, at any
  // time. Off by default; a server that predates the field omits it.
  endConflictsOnLaunch?: boolean;
  // Order of the user's pinnable sidebar apps after the locked Dashboard
  // row. Optional because nexus-service does not implement this field yet:
  // GET /preferences never returns it and POST /preferences silently drops
  // it (UiSettings/UiSettingsPatch on the service carry no matching
  // property), so today this array is durable only within the browser's own
  // local cache for the current profile/window context, not across it. The
  // client falls back to DEFAULT_PINNED_TAIL when absent.
  pinnedSidebarApps?: string[];
  // User-dragged order of the unpinned sidebar apps. Absent until the user
  // reorders, or from a service that predates the field.
  sidebarAppOrder?: string[];
  // True while the user has collapsed the dashboard sidebar by hand. Absent
  // from a service that predates the field.
  sidebarCollapsed?: boolean;
  // One-time marker: the OEM bake-in app's dashboard widget + sidebar pin
  // have been reconciled onto this profile. Optional - older services
  // return Preferences without this field, which the client treats as false.
  oemAppSeeded?: boolean;
  // Per-page density of the dashboard lighting/cooling pages
  // ('simple' | 'advanced'). Optional - older services omit them, and the
  // client keeps its local values.
  lightingDashboardMode?: string;
  coolingDashboardMode?: string;
  /** Pre-split flag, still sent so an older service keeps working; each page's own flag falls back to it. */
  showUncontrolledDevices?: boolean;
  showUncontrolledLightingDevices?: boolean;
  showUncontrolledCoolingDevices?: boolean;
  lightingView3d?: boolean;
  coolingView3d?: boolean;
  coolingFlowMode?: CoolingFlowMode;
  coolingCollisionShapes?: boolean;
  hiddenSidebarDevices?: string[];
  /** Lighting widget history, `#RRGGBB`, most recent first. Absent from a service that predates the field. */
  recentStaticColors?: string[];
  /** Lighting widget history of effect keys, most recent first. Absent from a service that predates the field. */
  recentAnimations?: string[];
}

export interface UpdatePrefs {
  updateMode: UpdateMode;
  updateChannel: UpdateChannel;
  lastDismissedUpdateVersion: string;
}

// Display-unit choices. The service stores/echoes the strings verbatim; the
// client owns their meaning (see lib/units.ts). Optional throughout - an older
// service returns Preferences without this block, which the client treats as
// the defaults.
export interface UnitsPrefs {
  monitoringTempUnit?: TempUnit;
  timeFormat?: TimeFormat;
  numberFormat?: NumberFormat;
  monitoringWholeNumbers?: boolean;
  dateFormat?: DateFormat;
}

// preferences.features - the four global feature switches (Lighting, Cooling,
// Monitoring, Diagnostics). Mirrors nexus-service's FeaturesSettings /
// FeaturesSettingsPatch verbatim; one type covers both read and write since
// every field is already optional. Absent = true (the service default), on
// both GET (an older service omits the block) and PATCH (omitted fields are
// left unchanged).
export interface FeaturesPrefs {
  lighting?: boolean;
  cooling?: boolean;
  monitoring?: boolean;
  diagnostics?: boolean;
}

// Nested preferences shape - same nesting on read (GET /preferences) and
// write (POST /preferences). Per-domain sub-patches are partial; omitted
// fields are unchanged.
export interface Preferences {
  theme: ThemeSettings;
  panel: PanelSettings;
  monitoring: MonitoringSettings;
  cooling: CoolingPrefs;
  ui: UiPrefs;
  update?: UpdatePrefs;
  units?: UnitsPrefs;
  diagnostics?: DiagnosticsPrefs;
  features?: FeaturesPrefs;
  // Windows-only: seconds the service holds hardware enumeration for on a
  // boot-time start, clamped server-side to 0..60. Optional - an older service
  // omits it, and the client then keeps its last known value.
  startupDelaySeconds?: number;
  // Machine-level (not per-profile): false stops reading the temperature
  // sensor on each memory stick. Applies live. Missing means true.
  readRamTemperatures?: boolean;
  // Machine-level: false stops scanning USB serial ports for in-line GPU power
  // meters. Applies live. Missing means true.
  powerMonitorsEnabled?: boolean;
  // Linux-only, machine-level: lets Nexus drive AMD graphics card lighting.
  // Missing means off. The Applicable flag is read-only and true only on
  // Linux; an older service omits both.
  amdGpuLighting?: boolean;
  amdGpuLightingApplicable?: boolean;
}

export interface PreferencesPatch {
  theme?: Partial<ThemeSettings>;
  panel?: Partial<PanelSettings>;
  monitoring?: Partial<MonitoringSettings>;
  cooling?: Partial<CoolingPrefs>;
  ui?: Partial<UiPrefs>;
  update?: Partial<UpdatePrefs>;
  units?: Partial<UnitsPrefs>;
  diagnostics?: DiagnosticsPrefsPatch;
  features?: FeaturesPrefs;
  startupDelaySeconds?: number;
  readRamTemperatures?: boolean;
  // Machine-level: false stops scanning USB serial ports for in-line GPU power
  // meters. Applies live. Missing means true.
  powerMonitorsEnabled?: boolean;
  amdGpuLighting?: boolean;
}

/** One login-to-profile assignment. accountAvailable is false when the account no longer resolves on the machine. */
export interface ProfileAssignment {
  profileId: string;
  userId: string;
  displayName: string;
  accountAvailable: boolean;
}

/** The console user. supported false means the service cannot tell logins apart; every other field is then empty. */
export interface SessionUser {
  supported: boolean;
  userId: string;
  displayName: string;
  isAdmin: boolean;
  assignedProfileId: string | null;
}

export interface SessionAccount {
  userId: string;
  name: string;
  displayName: string;
  isAdmin: boolean;
}

interface GetProfilesResponse {
  profiles: ProfileEntry[];
  activeId: string;
  /** Set, with an empty list, while the signed-in account has not decided about a library that belongs to another account. */
  libraryDecisionAccountId?: string | null;
  /** True, with an empty list, while the previous account's profiles are still being restored; a missing field reads as false. */
  libraryRestorePending?: boolean;
  /** The account the service computed this answer for, so a list fetched before a sign-in is recognizable as stale. */
  forAccountId?: string | null;
  /** Absent from a service that predates per-account profiles. */
  assignments?: ProfileAssignment[];
  session?: SessionUser;
}

/** Stable `msg` codes of the per-account profile calls. */
export const PROFILE_ASSIGNED_TO_OTHER = 'profile_assigned_to_other';
export const ADMIN_REQUIRED = 'admin_required';
export const ACCOUNT_NOT_FOUND = 'account_not_found';
export const USER_ALREADY_ASSIGNED = 'user_already_assigned';

/** Envelope of a failed per-account call; the extra fields appear only on the code that documents them. */
export interface AssignmentErrorBody {
  error?: boolean;
  msg?: string;
  /** 403 profile_assigned_to_other: who owns the profile. */
  assignedTo?: { userId: string; displayName: string };
  /** 409 user_already_assigned: the profile the login already holds. */
  profileId?: string;
}

// error/msg mirror the service's ApiResponse envelope, present on every
// response (including success); profile is populated only on success.
export interface ProfileResponse {
  error?: boolean;
  msg?: string;
  profile?: ProfileEntry;
  /** Set when the file carried a PC setup. */
  pcSetup?: string;
  /** Set when the file carried this PC's lighting wiring. */
  wiring?: WiringImportOutcome;
}

export interface WiringImportOutcome {
  /** 'applied' after a replace; 'filled' after a new-profile import, which only wires devices with none on this PC. */
  outcome: 'applied' | 'filled' | 'skipped_new_profile';
  restored: number;
  /** Device ids the file covers that this PC does not show. */
  absent: string[];
  /** Device ids whose wiring in the file could not be read. */
  invalid: string[];
  /** Device ids a new-profile import left alone because they already have wiring here. */
  kept?: string[];
}

type WiringNoteKey =
  | 'profile.importWiringSkipped'
  | 'profile.importWiringPartial'
  | 'profile.importWiringFilled'
  | 'profile.importWiringFilledSome'
  | 'profile.importWiringNone';

/** The import notice a wiring outcome calls for, or null when a replace restored everything. */
export const wiringNoteKey = (w: WiringImportOutcome | undefined): WiringNoteKey | null => {
  if (!w) return null;
  if (w.outcome === 'skipped_new_profile') return 'profile.importWiringSkipped';
  const skipped = (w.absent?.length ?? 0) + (w.invalid?.length ?? 0);
  if (w.outcome === 'filled') {
    if (w.restored === 0) return 'profile.importWiringNone';
    return skipped + (w.kept?.length ?? 0) === 0 ? 'profile.importWiringFilled' : 'profile.importWiringFilledSome';
  }
  return skipped > 0 ? 'profile.importWiringPartial' : null;
};

export interface ProfileFetchResult<T> {
  status: number;
  body: T | null;
}

/** A profile import the service answered, or the privileged Deck actions it listed instead after an ask. */
/** An import's answer for the file's Deck keys while Devices is shared and they differ: keep makes Devices per-profile. */
export type DeviceKeysMode = 'keep' | 'drop';
export type ProfileImportResult =
  | ({ kind: 'done' } & ProfileFetchResult<ProfileResponse>)
  | PrivilegedRefusal
  | { kind: 'deviceKeys' };

interface SwitchProfileResponse {
  switched: string;
  prefs: Preferences;
}

export const fetchProfiles = () =>
  fetchService<GetProfilesResponse>('/profiles');

// Status-preserving fetch for the three profile mutations whose non-2xx body
// carries a machine error code (profile_name_taken) the caller must branch
// on. postService collapses any non-2xx to null, discarding that body -
// unusable here. Built on authFetchWithStatus (not a hand-rolled fetch) so
// these calls keep the same relay / LAN-sealed tunnel routing as every other
// local-service call - unlike cloud.ts's api.hellonexus.com calls, these hit
// the local service and MUST tunnel off-LAN.
async function profileFetch<T>(path: string, method: string, body?: unknown): Promise<ProfileFetchResult<T>> {
  const { response, status } = await authFetchWithStatus(path, { method, body });
  if (!response) return { status, body: null };
  let parsedBody: T | null = null;
  try { parsedBody = (await response.json()) as T; } catch { parsedBody = null; }
  return { status, body: parsedBody };
}

export const createProfile = (name: string) =>
  profileFetch<ProfileResponse>('/profiles/create', 'POST', { name });

/** Switch that keeps the status and body, so the 403 profile_assigned_to_other owner reaches the caller. */
export const switchProfileDetailed = (id: string) =>
  profileFetch<Partial<SwitchProfileResponse> & AssignmentErrorBody>(`/profiles/${encodeURIComponent(id)}/switch`, 'POST', {});

/** Admin only. Resolves to the status so callers can tell admin_required (403) and session_unsupported (501) apart. */
export const fetchSessionAccounts = async (): Promise<{ status: number; accounts: SessionAccount[] }> => {
  const { status, body } = await profileFetch<{ accounts?: SessionAccount[] }>('/session/accounts', 'GET');
  return { status, accounts: Array.isArray(body?.accounts) ? body.accounts : [] };
};

/** move: true makes the service clear the login's current profile and set this one in one step. */
export const setProfileAssignment = (profileId: string, userId: string, move = false) =>
  profileFetch<AssignmentErrorBody>(`/profiles/${encodeURIComponent(profileId)}/assignment`, 'PUT', move ? { userId, move: true } : { userId });

export const clearProfileAssignment = (profileId: string) =>
  profileFetch<AssignmentErrorBody>(`/profiles/${encodeURIComponent(profileId)}/assignment`, 'DELETE');

export const renameProfile = (id: string, name: string) =>
  profileFetch<ProfileResponse>(`/profiles/${encodeURIComponent(id)}/rename`, 'POST', { name });

export const deleteProfile = (id: string) =>
  deleteService(`/profiles/${encodeURIComponent(id)}`);

export const fetchPreferences = (signal?: AbortSignal) =>
  fetchService<Preferences>('/preferences', signal);

export const savePreferences = (patch: PreferencesPatch, headers?: Record<string, string>) =>
  postService('/preferences', patch, undefined, headers);

export interface SharingConfig {
  primaryProfileId: string | null;
  sharedCategories: ProfileCategory[];
  allCategories: ProfileCategory[];
  // Active-profile user-preset count per category (e.g. saved lighting
  // effects, Stream Deck profiles). Only lighting and device are ever > 0
  // today. Defaulted to {} in fetchSharing for an older service that omits it.
  counts: Record<string, number>;
}

export const fetchSharing = async (): Promise<SharingConfig | null> => {
  const data = await fetchService<SharingConfig>('/profiles/sharing');
  return data ? { ...data, counts: data.counts ?? {} } : null;
};

export const setPrimaryProfile = (profileId: string) =>
  putService('/profiles/sharing/primary', { profileId });

export const setCategoryShared = (category: ProfileCategory, shared: boolean) =>
  putService('/profiles/sharing/categories', { category, shared });

// Reset every per-profile (non-shared) category on the named profile.
// Shared categories are untouched. Does NOT cascade through Primary.
export const resetProfile = (profileId: string) =>
  postService(`/profiles/${encodeURIComponent(profileId)}/reset`, {});

// Reset one category. If the category is Shared the service redirects the
// reset to the Primary's data and the change applies to all profiles. If
// per-profile, only the named profile is touched.
export const resetProfileCategory = (profileId: string, category: ProfileCategory) =>
  postService(`/profiles/${encodeURIComponent(profileId)}/reset/${encodeURIComponent(category)}`, {});

/** Characters Windows, macOS, or Linux refuse in a file name; the browser drops control characters itself. */
const UNSAFE_FILE_CHARS = /[<>:"/\\|?*]/g;

/** `<profile name>.nexusprofile`: the profile's settings and app data, with the uploaded images and media its presets use. */
export async function exportProfile(id: string, name: string): Promise<void> {
  try {
    const token = await getToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const resp = await fetch(resolveHttp(`/profiles/${encodeURIComponent(id)}/export`), { ...loopbackFetchInit, headers });
    if (!resp.ok) return;
    const blob = await resp.blob();
    const safeName = name.replace(UNSAFE_FILE_CHARS, '').trim() || 'profile';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.nexusprofile`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch { /* ignore download errors */ }
}

export interface ProfileFileInfo {
  name: string;
  appIds: string[];
  format: string;
}

/** Reads a profile file without importing it; null when the service cannot parse it. The service tells JSON and legacy zip apart by content. */
export async function inspectProfileFile(file: File): Promise<ProfileFileInfo | null> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { response, status } = await postServiceBytesWithStatus('/profiles/import/inspect', bytes, 'application/octet-stream');
    if (!response || status !== 200) return null;
    const body = (await response.json()) as Partial<ProfileFileInfo>;
    return { name: body.name ?? '', appIds: Array.isArray(body.appIds) ? body.appIds : [], format: body.format ?? '' };
  } catch {
    return null;
  }
}

/** Imports a profile file; with `privileged` `ask`, a file holding privileged Deck actions comes back as their kinds instead. */
export async function importProfileFile(
  file: File, replace = false, includeAppData = true, privileged?: PrivilegedSend, deviceKeys?: DeviceKeysMode | 'ask',
): Promise<ProfileImportResult> {
  const query = [
    replace ? 'replace=true' : '',
    includeAppData ? '' : 'appData=skip',
    privileged ? `privileged=${privileged}` : '',
    deviceKeys ? `deviceKeys=${deviceKeys}` : '',
  ].filter(Boolean).join('&');
  const path = query ? `/profiles/import?${query}` : '/profiles/import';
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { response, status } = await postServiceBytesWithStatus(path, bytes, 'application/octet-stream');
    if (!response) return { kind: 'done', status, body: null };
    let body: ProfileResponse | null = null;
    try { body = (await response.json()) as ProfileResponse; } catch { body = null; }
    if (deviceKeys === 'ask' && status === 409 && body?.msg === 'device_keys_shared') return { kind: 'deviceKeys' };
    const kinds = privileged === 'ask' ? privilegedKinds(status, body) : null;
    return kinds ? { kind: 'privileged', kinds } : { kind: 'done', status, body };
  } catch {
    return { kind: 'done', status: 0, body: null };
  }
}
