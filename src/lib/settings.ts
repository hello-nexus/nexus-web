// Settings persistence layer.
// All settings stored in localStorage, exposed via typed getters/setters.
import type { UpdateChannel, UpdateMode } from '../api/update';
import { DEFAULT_SMART_POLL_SECONDS } from '../api/smartPoll';
import { DEFAULT_HISTORY_RETENTION_DAYS } from '../api/historyStorage';
import {
  DEFAULT_TEMP_UNIT, DEFAULT_TIME_FORMAT, DEFAULT_NUMBER_FORMAT, DEFAULT_MONITORING_WHOLE_NUMBERS, DEFAULT_DATE_FORMAT,
  type TempUnit, type TimeFormat, type NumberFormat, type DateFormat,
} from './units';

// ── Constants ────────────────────────────────────────────────────────────────

export const LANGUAGES = ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'de', 'nl', 'fr', 'es', 'it', 'pt', 'pt-BR', 'ru', 'tr', 'pl', 'cs', 'fur'] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<Language, string> = {
  en: 'English',
  'zh-TW': '繁體中文',
  'zh-CN': '简体中文',
  ja: '日本語',
  ko: '한국어',
  de: 'Deutsch',
  nl: 'Nederlands',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
  pt: 'Português',
  'pt-BR': 'Português (Brasil)',
  ru: 'Русский',
  tr: 'Türkçe',
  pl: 'Polski',
  cs: 'Čeština',
  fur: 'Furlan',
};

export const LANGUAGE_FLAGS: Record<Language, string> = {
  en: '\u{1F1FA}\u{1F1F8}',
  'zh-TW': '\u{1F1F9}\u{1F1FC}',
  'zh-CN': '\u{1F1E8}\u{1F1F3}',
  ja: '\u{1F1EF}\u{1F1F5}',
  ko: '\u{1F1F0}\u{1F1F7}',
  de: '\u{1F1E9}\u{1F1EA}',
  nl: '\u{1F1F3}\u{1F1F1}',
  fr: '\u{1F1EB}\u{1F1F7}',
  es: '\u{1F1EA}\u{1F1F8}',
  it: '\u{1F1EE}\u{1F1F9}',
  pt: '\u{1F1F5}\u{1F1F9}',
  'pt-BR': '\u{1F1E7}\u{1F1F7}',
  ru: '\u{1F1F7}\u{1F1FA}',
  tr: '\u{1F1F9}\u{1F1F7}',
  pl: '\u{1F1F5}\u{1F1F1}',
  cs: '\u{1F1E8}\u{1F1FF}',
  // Friûl has no Unicode flag emoji. Required by the exhaustive Record type;
  // the value is unused - GeneralTab special-cases fur and renders its flag
  // from an image asset instead.
  fur: '',
};


export const THEME_MODES = ['system', 'dark', 'light'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/** What the Cooling 3D view draws: case and airflow, the case alone, or the airflow alone. */
export const COOLING_FLOW_MODES = ['both', 'case', 'airflow'] as const;
export type CoolingFlowMode = (typeof COOLING_FLOW_MODES)[number];
export const DEFAULT_COOLING_FLOW_MODE: CoolingFlowMode = 'both';

// Dashboard background style. 'glass' = transparent backdrop revealing the
// native OS frosted-glass material, 'gradient' = flowing accent ribbons,
// 'flat' = solid theme color.
export const BACKGROUND_MODES = ['glass', 'gradient', 'flat'] as const;
export type BackgroundMode = (typeof BACKGROUND_MODES)[number];

// Accent source. 'system' tracks the OS accent colour (pushed by the native
// shell); 'custom' uses the user-picked accentColor.
export type AccentSource = 'system' | 'custom';

// Density of a dashboard page (lighting and cooling carry one each). 'simple'
// replaces the full page (mode tabs, preset toolbar, right sidebar) with a
// reduced hero layout; 'advanced' is the full page. Server-mirrored under
// ui.lightingDashboardMode / ui.coolingDashboardMode; the service defaults
// new installs to 'simple' and migrates pre-existing installs to 'advanced'.
export const DASHBOARD_MODES = ['simple', 'advanced'] as const;
export type DashboardMode = (typeof DASHBOARD_MODES)[number];

// Accent color - user-selectable in Settings, hex #rrggbb. Other accent
// tokens (glow, deep, soft, glow-shadow, the --accent-text variants) derive
// from it per-theme in applyAccentColor(). First-paint fallback before
// localStorage or the /defaults cache loads. Must mirror
// nexus-service/data/install-defaults.json → theme.accentColor.
export const DEFAULT_ACCENT = '#2563eb';

// Preset swatch grid for the settings picker. Two rows of ten, paired by
// column: row 1 is the saturated choice, row 2 is the same hue with lower
// saturation and lightness. Deep blue (the default accent) leads.
export const PRESET_ACCENTS = [
  // Row 1 - primary family choices
  '#2563eb', // Deep blue (default)
  '#3b82f6', // Blue
  '#8b5cf6', // Violet
  '#ec4899', // Pink
  '#ef4444', // Red
  '#f97316', // Orange
  '#f59e0b', // Amber
  '#16c963', // Green
  '#0bbfa9', // Teal
  '#06b6d4', // Cyan
  // Row 2 - softer siblings (lower S, darker L), paired by column
  '#3e63b8', // Soft blue
  '#5a85c6', // Soft sky
  '#8e83c0', // Soft violet
  '#b96b94', // Soft pink
  '#bf6363', // Soft red
  '#bd7958', // Soft orange
  '#bd8d42', // Soft amber
  '#5fa07e', // Soft green
  '#509995', // Soft teal
  '#4f9aab', // Soft cyan
] as const;

// Deck button glyph palette. Single source for the picker; deck auto-tints
// (deckIcons CATEGORY_COLOR, deckPreviewData) must stay members of this list
// so a saved slot.color always matches a pickable swatch. Hues deliberately
// differ from PRESET_ACCENTS: configs persist these exact hexes, so changing
// one strands existing slots with a color the picker no longer offers.
export const DECK_SWATCHES = [
  '#ef4444', '#f97316', '#f59e0b', '#22c55e', '#14b8a6', '#06b6d4',
  '#3b82f6', '#8b5cf6', '#a855f7', '#ec4899', '#64748b', '#ffffff',
] as const;

// ── Types ────────────────────────────────────────────────────────────────────

export interface GeneralSettings {
  language: Language;
  themeMode: ThemeMode;
  accentColor: string;
  // Last colour picked from the accent palette's custom slot. Kept apart from
  // accentColor so the slot still shows it once a preset is selected. '' = the
  // slot has never been used. Server-mirrored under theme.customAccentColor.
  customAccentColor: string;
  backgroundMode: BackgroundMode;
  accentSource: AccentSource;
  startOnLogin: boolean;
  showConflictAlerts: boolean;
  autoKillConflictsAtStartup: boolean;
  /** Catalog ids excluded from the startup shutdown; every other known app is included. */
  conflictAutoKillExclusions: string[];
  notifyConflictLaunches: boolean;
  endConflictsOnLaunch: boolean;
  monitoringDetailedCollapsed: string[];
  monitoringEventsEnabled: boolean;
  monitoringFpsOverlayEnabled: boolean;
  smartPollSeconds: Record<string, number>;
  smartPollDefaultSeconds: number;
  smartPollPerDrive: boolean;
  liveDriveActivity: boolean;
  historyRetentionDays: number;
  monitoringEventKindsHidden: string[];
  showMacStatusBarIcon: boolean;
  showWindowsTrayIcon: boolean;
  // Reopen the window on the page it was last closed on (see useLastRoute).
  // Client-only: the route it governs lives in the service's process memory.
  rememberLastPage: boolean;
  // Order of pinnable sidebar apps after the locked Dashboard row. Each
  // entry is a PinnableAppKey ('monitoring' | 'lighting' | 'cooling' |
  // 'diagnostics' | 'devices'). Server-mirrored under ui.pinnedSidebarApps so
  // it follows the profile.
  pinnedSidebarApps: string[];
  // User-dragged order of the unpinned sidebar apps; empty = sorted by name.
  // Server-mirrored under ui.sidebarAppOrder.
  sidebarAppOrder: string[];
  // True while the user has collapsed the dashboard sidebar by hand.
  // Server-mirrored under ui.sidebarCollapsed.
  sidebarCollapsed: boolean;
  // When true, lighting + cooling widgets render the full controls
  // (animation/mirror/static buttons on lighting, response chart +
  // silent/balanced/turbo chips on cooling); default false (single-icon
  // -with-arrows layout). Client-only, not in the server preferences pipeline.
  widgetAdvancedMode: boolean;
  // Per-page density of the dashboard lighting/cooling pages (see
  // DashboardMode). Server-mirrored under ui.lightingDashboardMode /
  // ui.coolingDashboardMode.
  lightingDashboardMode: DashboardMode;
  coolingDashboardMode: DashboardMode;
  // False hides every device with Nexus Control off from that page's device
  // rail. One per page: wanting every light listed says nothing about wanting
  // every fan listed. Server-mirrored under
  // ui.showUncontrolledLightingDevices / ui.showUncontrolledCoolingDevices,
  // each seeded from the single pre-split ui.showUncontrolledDevices.
  showUncontrolledLightingDevices: boolean;
  showUncontrolledCoolingDevices: boolean;
  // Whether the Lighting and Cooling pages open on their 3D view; one per page. Server-mirrored under ui.lightingView3d / ui.coolingView3d.
  lightingView3d: boolean;
  coolingView3d: boolean;
  // What the Cooling 3D view draws: case and airflow, the case alone, or the airflow alone. Server-mirrored under ui.coolingFlowMode.
  coolingFlowMode: CoolingFlowMode;
  // Whether the Cooling 3D view draws the solver's collision shapes instead of the case model. Server-mirrored under ui.coolingCollisionShapes.
  coolingCollisionShapes: boolean;
  // Sidebar DEVICES row keys the user hid. Server-mirrored under ui.hiddenSidebarDevices.
  hiddenSidebarDevices: string[];
  // Lighting widget history, most recent first. Server-mirrored under ui.recentStaticColors / ui.recentAnimations.
  recentStaticColors: string[];
  recentAnimations: string[];
  // Widget types added through any Add a widget picker, most recent first. Server-mirrored under ui.recentWidgets.
  recentWidgets: string[];
  // Display-unit choices. Server-mirrored under the preferences `units` block
  // so they follow the profile. See lib/units.ts for their meaning. The
  // monitoring temperature unit governs in-app hardware temps only; outdoor
  // weather keeps its own per-widget unit.
  monitoringTempUnit: TempUnit;
  timeFormat: TimeFormat;
  numberFormat: NumberFormat;
  // Round monitoring readouts (temperature, power, percent, flow, noise, frequency) to whole numbers.
  monitoringWholeNumbers: boolean;
  dateFormat: DateFormat;
  updateMode?: UpdateMode;
  updateChannel?: UpdateChannel;
  lastDismissedUpdateVersion?: string;
  // Windows-only: seconds to wait before starting Nexus at system startup.
  // Server-mirrored under the preferences top-level startupDelaySeconds field.
  startupDelaySeconds: number;
  // Machine-level; server-mirrored under the preferences top-level readRamTemperatures field.
  readRamTemperatures: boolean;
  // Machine-level; server-mirrored under the preferences top-level powerMonitorsEnabled field.
  powerMonitorsEnabled: boolean;
  // Linux-only; server-mirrored under the preferences top-level amdGpuLighting field.
  amdGpuLighting: boolean;
  // Global feature switches (default on). Server-mirrored under the
  // preferences `features` block; the localStorage boot mirror is what lets a
  // reload of an already-disabled page render the FeatureDisabled shell on
  // the first frame instead of flashing the live page before the server
  // hydrate lands.
  featureLightingEnabled: boolean;
  featureCoolingEnabled: boolean;
  featureMonitoringEnabled: boolean;
  featureDiagnosticsEnabled: boolean;
}

export interface NexusSettings {
  general: GeneralSettings;
}

// ── Defaults ─────────────────────────────────────────────────────────────────

// First-paint defaults - used only when localStorage is empty AND the
// /defaults cache hasn't loaded yet. Canonical values live in
// nexus-service/data/install-defaults.json (theme.* and monitoring.*); keep
// in sync.
export function getDefaultSettings(): NexusSettings {
  return {
    general: {
      language: 'en',
      themeMode: 'system',
      accentColor: DEFAULT_ACCENT,
      customAccentColor: '',
      backgroundMode: 'glass',
      accentSource: 'system',
      startOnLogin: false,
      showConflictAlerts: true,
      autoKillConflictsAtStartup: true,
      conflictAutoKillExclusions: [],
      notifyConflictLaunches: true,
      endConflictsOnLaunch: false,
      monitoringDetailedCollapsed: [],
      monitoringEventsEnabled: true,
      monitoringFpsOverlayEnabled: true,
      smartPollSeconds: {},
      smartPollDefaultSeconds: DEFAULT_SMART_POLL_SECONDS,
      smartPollPerDrive: false,
      liveDriveActivity: true,
      historyRetentionDays: DEFAULT_HISTORY_RETENTION_DAYS,
      monitoringEventKindsHidden: [],
      showMacStatusBarIcon: true,
      showWindowsTrayIcon: true,
      rememberLastPage: true,
      pinnedSidebarApps: ['monitoring', 'lighting', 'cooling', 'diagnostics'],
      sidebarAppOrder: [],
      sidebarCollapsed: false,
      widgetAdvancedMode: false,
      lightingDashboardMode: 'simple',
      coolingDashboardMode: 'simple',
      showUncontrolledLightingDevices: true,
      showUncontrolledCoolingDevices: true,
      lightingView3d: false,
      coolingView3d: false,
      coolingFlowMode: 'both',
      coolingCollisionShapes: false,
      hiddenSidebarDevices: [],
      recentStaticColors: [],
      recentAnimations: [],
      recentWidgets: [],
      monitoringTempUnit: DEFAULT_TEMP_UNIT,
      timeFormat: DEFAULT_TIME_FORMAT,
      numberFormat: DEFAULT_NUMBER_FORMAT,
      monitoringWholeNumbers: DEFAULT_MONITORING_WHOLE_NUMBERS,
      dateFormat: DEFAULT_DATE_FORMAT,
      startupDelaySeconds: 0,
      readRamTemperatures: false,
      powerMonitorsEnabled: true,
      amdGpuLighting: false,
      featureLightingEnabled: true,
      featureCoolingEnabled: true,
      featureMonitoringEnabled: true,
      featureDiagnosticsEnabled: true,
    },
  };
}

// ── Persistence ──────────────────────────────────────────────────────────────

const STORAGE_KEY = 'nexus_settings';

const HEX6_RE = /^#[0-9a-f]{6}$/i;

function normalizeAccent(candidate: unknown): string {
  return typeof candidate === 'string' && HEX6_RE.test(candidate)
    ? candidate.toLowerCase()
    : DEFAULT_ACCENT;
}

/** Same as normalizeAccent but '' (slot never used) is a valid value, not a
 *  reason to fall back to the default accent. */
function normalizeCustomAccent(candidate: unknown): string {
  return typeof candidate === 'string' && HEX6_RE.test(candidate)
    ? candidate.toLowerCase()
    : '';
}

export function loadSettings(): NexusSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const defaults = getDefaultSettings();
      const merged: NexusSettings = {
        general: { ...defaults.general, ...parsed.general },
      };
      merged.general.accentColor = normalizeAccent(merged.general.accentColor);
      merged.general.customAccentColor = normalizeCustomAccent(merged.general.customAccentColor);
      return merged;
    }
  } catch { /* corrupt data - reset */ }
  return getDefaultSettings();
}

export function saveSettings(settings: NexusSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

/**
 * The language explicitly persisted in stored settings, or null when none was
 * ever saved. loadSettings() can't make that distinction (it merges defaults,
 * so an unset language reads as 'en'); the marketing site needs it to prefer
 * a saved choice over browser-language detection.
 */
export function loadStoredLanguage(): Language | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const lang: unknown = JSON.parse(raw)?.general?.language;
    return LANGUAGES.includes(lang as Language) ? (lang as Language) : null;
  } catch {
    return null;
  }
}

export function cachePreferencesLocally(prefs: {
  language?: string; themeMode?: string; accentColor?: string;
  customAccentColor?: string;
  showConflictAlerts?: boolean;
  monitoringDetailedCollapsed?: string[];
  showMacStatusBarIcon?: boolean;
  showWindowsTrayIcon?: boolean;
  pinnedSidebarApps?: string[];
  sidebarAppOrder?: string[];
}): void {
  const current = loadSettings();
  if (prefs.language) current.general.language = prefs.language as Language;
  if (prefs.themeMode) current.general.themeMode = prefs.themeMode as ThemeMode;
  if (prefs.accentColor) current.general.accentColor = prefs.accentColor;
  // Not `if (truthy)`: '' is a meaningful value here (slot cleared / never used).
  if (prefs.customAccentColor !== undefined) current.general.customAccentColor = prefs.customAccentColor;
  if (prefs.showConflictAlerts !== undefined) current.general.showConflictAlerts = prefs.showConflictAlerts;
  if (prefs.monitoringDetailedCollapsed !== undefined) current.general.monitoringDetailedCollapsed = prefs.monitoringDetailedCollapsed;
  if (prefs.showMacStatusBarIcon !== undefined) current.general.showMacStatusBarIcon = prefs.showMacStatusBarIcon;
  if (prefs.showWindowsTrayIcon !== undefined) current.general.showWindowsTrayIcon = prefs.showWindowsTrayIcon;
  if (prefs.pinnedSidebarApps !== undefined) current.general.pinnedSidebarApps = prefs.pinnedSidebarApps;
  if (prefs.sidebarAppOrder !== undefined) current.general.sidebarAppOrder = prefs.sidebarAppOrder;
  saveSettings(current);
}

// ── Theme mode application ───────────────────────────────────────────────────

// The host OS theme published by the service (prefs theme.resolvedThemeMode),
// used only by applyThemeMode for the dashboard DOM. '' until reported (e.g. a
// Linux host). Panels never read it: they pass the host theme explicitly.
let hostThemeMode: '' | 'dark' | 'light' = '';

/** Record the host OS theme; returns true when it changed. */
export function setHostThemeMode(value: string | undefined): boolean {
  const next = value === 'dark' || value === 'light' ? value : '';
  if (next === hostThemeMode) return false;
  hostThemeMode = next;
  return true;
}

/**
 * Resolve effective theme: 'dark' or 'light'. 'system' follows `host` (the host
 * OS theme) when given, else this browser's own media query.
 */
export function resolveTheme(mode: ThemeMode, host: '' | 'dark' | 'light' = ''): 'dark' | 'light' {
  if (mode === 'system') {
    if (host) return host;
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return mode;
}

// Last applied accent - kept in-module so applyThemeMode() can re-derive
// shades when the user flips dark ↔ light without needing the caller to
// thread the accent through.
let currentAccent = DEFAULT_ACCENT;

/** The accent last applied to the page, as #rrggbb (the Build frame mirrors it). */
export function currentAccentColor(): string {
  return currentAccent;
}

// Match the --bg-elevated chrome tokens in src/styles/variables.scss (the top
// bar is what sits under the URL bar). Kept in sync manually so the iOS Safari
// URL bar / overscroll area painted via the theme-color meta matches the
// chrome the user actually sees at the top edge.
const THEME_COLOR_DARK = '#0f0f0f';
const THEME_COLOR_LIGHT = '#ecedf4';

/**
 * Set the html `data-theme` attribute and the iOS Safari / Chrome address-bar
 * color so the browser chrome (URL bar, overscroll, scrollbars) matches the
 * page background. Caller passes an already-resolved 'dark' | 'light' value;
 * use applyThemeMode if you have a raw ThemeMode (incl. 'system'/'auto').
 *
 * Separate from applyThemeMode so surfaces with independent theme state
 * (e.g. the phone panel) update html chrome without touching the desktop
 * accent.
 */
export function applyHtmlChromeTheme(resolved: 'dark' | 'light'): void {
  document.documentElement.setAttribute('data-theme', resolved);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', resolved === 'light' ? THEME_COLOR_LIGHT : THEME_COLOR_DARK);
  }
}

/**
 * The mode a synced panel follows: the desktop's manual Light/Dark as is; for
 * the desktop's 'system', the host OS theme the service publishes (not this
 * device's own media query). Stays 'system' when unpublished.
 */
export function syncedAppThemeMode(appThemeMode: ThemeMode, appResolvedThemeMode: '' | 'dark' | 'light'): ThemeMode {
  return appThemeMode === 'system' && appResolvedThemeMode ? appResolvedThemeMode : appThemeMode;
}

/** Apply the theme mode by toggling a data attribute on <html>. */
export function applyThemeMode(mode: ThemeMode): void {
  applyHtmlChromeTheme(resolveTheme(mode, hostThemeMode));
  // Re-derive accent shades for the newly effective theme mode.
  applyAccentColor(currentAccent);
}

/**
 * Apply the dashboard background style by toggling `data-bg` on <html> (CSS
 * reads it for the flat base color) and notifying <AppBackdrop> via a window
 * event so it can swap the rendered layer (ribbons / none).
 */
export function applyBackgroundMode(mode: BackgroundMode): void {
  document.documentElement.setAttribute('data-bg', mode);
  window.dispatchEvent(new CustomEvent('nexus:bg-mode', { detail: mode }));
}

/** Listen for OS theme changes when mode is 'system'. Returns a cleanup function. */
export function watchSystemTheme(mode: ThemeMode): () => void {
  if (mode !== 'system') return () => {};
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const handler = () => applyThemeMode('system');
  mq.addEventListener('change', handler);
  return () => mq.removeEventListener('change', handler);
}

// ── Accent color derivation ──────────────────────────────────────────────────

function clamp(n: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, n));
}

/** Parse a #rrggbb hex into HSV (h: 0–360, s/v: 0–100). Used by the custom picker. */
export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const v = max;
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d !== 0) {
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) * 60; break;
      case g: h = ((b - r) / d + 2) * 60; break;
      case b: h = ((r - g) / d + 4) * 60; break;
    }
  }
  return { h, s: s * 100, v: v * 100 };
}

/** Build a #rrggbb hex from HSV (h: 0–360, s/v: 0–100). */
export function hsvToHex(h: number, s: number, v: number): string {
  const sN = s / 100;
  const vN = v / 100;
  const c = vN * sN;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hh < 1)      { r = c; g = x; }
  else if (hh < 2) { r = x; g = c; }
  else if (hh < 3) { g = c; b = x; }
  else if (hh < 4) { g = x; b = c; }
  else if (hh < 5) { r = x; b = c; }
  else             { r = c; b = x; }
  const m = vN - c;
  const toHex = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Parse a #rrggbb hex into HSL (h: 0–360, s/l: 0–100). */
function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) * 60; break;
      case g: h = ((b - r) / d + 2) * 60; break;
      case b: h = ((r - g) / d + 4) * 60; break;
    }
  }
  return { h, s: s * 100, l: l * 100 };
}

function hslCss(h: number, s: number, l: number, a?: number): string {
  const hh = ((h % 360) + 360) % 360;
  return a !== undefined && a < 1
    ? `hsla(${hh.toFixed(1)}, ${s.toFixed(1)}%, ${l.toFixed(1)}%, ${a.toFixed(3)})`
    : `hsl(${hh.toFixed(1)}, ${s.toFixed(1)}%, ${l.toFixed(1)}%)`;
}

// Relative luminance of an HSL colour.
function relativeLuminanceHsl(h: number, s: number, l: number): number {
  const sN = s / 100;
  const lN = l / 100;
  const c = (1 - Math.abs(2 * lN - 1)) * sN;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hh < 1)      { r = c; g = x; }
  else if (hh < 2) { r = x; g = c; }
  else if (hh < 3) { g = c; b = x; }
  else if (hh < 4) { g = x; b = c; }
  else if (hh < 5) { r = x; b = c; }
  else             { r = c; b = x; }
  const m = lN - c / 2;
  const toLin = (v: number) => {
    const n = v + m;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

/**
 * True when the accent should carry a black label instead of white.
 *
 * Deliberately not a pure contrast comparison: by WCAG alone 18 of the 20
 * preset accents would take black, which reads wrong on the blue/violet/pink
 * family. Black is reserved for the warm-to-green band, where a light fill
 * genuinely washes white out, and luminance alone cannot express that - orange
 * (0.33) sits below teal (0.40) and cyan (0.38), so any cutoff catching orange
 * catches those too. The hue window separates them; the floor keeps the muted
 * siblings (soft amber, soft green) on white.
 *
 * The luminance escape above the window is a readability floor: a near-white
 * custom accent of any hue takes black regardless.
 */
function needsDarkTextOnHsl(h: number, s: number, l: number): boolean {
  const L = relativeLuminanceHsl(h, s, l);
  const hue = ((h % 360) + 360) % 360;
  // Orange through bright green; excludes teal (~173) and cyan (~190).
  const warmToGreen = hue >= 20 && hue <= 160;
  return L > 0.6 || (warmToGreen && L > 0.32);
}

/**
 * Black or white, whichever reads on a fill of this colour. The same rule that
 * backs --accent-text, exposed for surfaces that must contrast against a colour
 * which is not the accent (a palette swatch, a user-chosen background).
 */
export function contrastTextOn(hex: string): string {
  const { h, s, l } = hexToHsl(normalizeAccent(hex));
  return needsDarkTextOnHsl(h, s, l) ? '#000000' : '#ffffff';
}

/** The --accent-glow-shadow tier's alpha; surfaces painting a body the same weight bake it in. */
export function accentShadowAlpha(mode: 'dark' | 'light'): number {
  return mode === 'dark' ? 0.45 : 0.35;
}

// Keeps --accent visible on the theme's surfaces: dark floors its lightness,
// light caps it. Every preset sits inside both bounds.
function themeAccentL(l: number, mode: 'dark' | 'light'): number {
  return mode === 'dark' ? Math.max(l, 35) : Math.min(l, 70);
}

// Glow/deep saturation floor, ramped in from zero so a gray accent keeps gray
// tiers instead of taking hexToHsl's achromatic hue (red).
function accentBaseS(s: number): number {
  return clamp(Math.max(s, Math.min(55, s * 5.5)));
}

// Black when either the pick or its bounded fill calls for it, so a near-white
// pick capped in light theme keeps a readable label.
function accentTextFor(h: number, s: number, pickL: number, l: number): string {
  return needsDarkTextOnHsl(h, s, pickL) || needsDarkTextOnHsl(h, s, l) ? '#000000' : '#ffffff';
}

// The "on" state of a toggle or selected control must stand out from the theme's
// control surface whatever accent is picked. The accent fill is used when it
// contrasts enough with that surface. A near-black accent in dark theme (or a
// near-white one in light) would vanish, so the fill falls back to the theme's
// foreground with the theme's background as its label.
//
// The surface luminances below are those of a control tile as painted in the
// sheet: the card fill plus the tile's own tint, over the sheet backdrop.
const ON_SURFACE_LUMINANCE = { dark: 0.076, light: 0.5 } as const;
const ON_MIN_CONTRAST = 3;
// A clearly colored accent stands out from a gray surface by its color alone, so it
// needs far less luminance contrast than a gray one.
const ON_COLORFUL_SATURATION = 35;
const ON_COLORFUL_MIN_CONTRAST = 1.3;
const ON_FALLBACK = {
  dark: { bg: '#f5f5f5', text: '#111111' },
  light: { bg: '#1a1a2e', text: '#ffffff' },
} as const;

export function accentOnVars(h: number, s: number, l: number, accentText: string, mode: 'dark' | 'light'): { fill: string; text: string } {
  const lum = relativeLuminanceHsl(h, s, l);
  const surface = ON_SURFACE_LUMINANCE[mode];
  const contrast = (Math.max(lum, surface) + 0.05) / (Math.min(lum, surface) + 0.05);
  const colorful = s >= ON_COLORFUL_SATURATION && contrast >= ON_COLORFUL_MIN_CONTRAST;
  if (contrast >= ON_MIN_CONTRAST || colorful) return { fill: hslCss(h, s, l), text: accentText };
  return { fill: ON_FALLBACK[mode].bg, text: ON_FALLBACK[mode].text };
}

/**
 * Derive all accent variants for a base hex and apply them as CSS custom
 * properties on <html>. Safe to call on every color-picker input event.
 *
 * Surface tokens (--bg, --bg-elevated, --bg-card, --border, …) stay pure
 * grayscale in both modes - only the accent highlights follow the user's
 * hue. The SCSS fallbacks in variables.scss are the canonical values.
 */
export function deriveAccentVars(hex: string, mode: 'dark' | 'light' = 'dark'): Record<string, string> {
  const safe = normalizeAccent(hex);
  const pick = hexToHsl(safe);
  const { h, s } = pick;
  const l = themeAccentL(pick.l, mode);

  // --accent keeps the pick's hue and saturation; only its lightness is bounded per theme.
  // Glow / deep variants still derive from a bounded base so extreme picks
  // (near-black, near-white) don't collapse into unusable shades.
  const baseS = accentBaseS(s);
  const baseL = mode === 'dark' ? clamp(l, 50, 66) : clamp(l, 40, 54);
  const glowL = mode === 'dark' ? clamp(baseL + 10, 58, 80) : clamp(baseL + 8, 48, 68);
  const deepL = mode === 'dark' ? clamp(baseL - 16, 22, 50) : clamp(baseL - 20, 14, 40);
  const deepS = baseS === 0 ? 0 : clamp(baseS + 5);
  const softAlpha       = mode === 'dark' ? 0.14 : 0.12;
  const glowShadowAlpha = accentShadowAlpha(mode);
  return {
    '--accent':             hslCss(h, s, l),
    '--accent-glow':        hslCss(h, baseS, glowL),
    '--accent-deep':        hslCss(h, deepS, deepL),
    '--accent-soft':        hslCss(h, s, l, softAlpha),
    '--accent-glow-shadow': hslCss(h, s, l, glowShadowAlpha),
    '--accent-text':        accentTextFor(h, s, pick.l, l),
  };
}

/**
 * The "on" fill and label for toggles and selected controls (see accentOnVars),
 * derived from the same bounded accent as deriveAccentVars.
 */
export function deriveAccentOnVars(hex: string, mode: 'dark' | 'light' = 'dark'): Record<string, string> {
  const pick = hexToHsl(normalizeAccent(hex));
  const l = themeAccentL(pick.l, mode);
  const on = accentOnVars(pick.h, pick.s, l, accentTextFor(pick.h, pick.s, pick.l, l), mode);
  return { '--accent-on': on.fill, '--accent-on-text': on.text };
}

export function applyAccentColor(hex: string): void {
  const safe = normalizeAccent(hex);
  currentAccent = safe;

  const effective = document.documentElement.getAttribute('data-theme') === 'light'
    ? 'light'
    : 'dark';
  const pick = hexToHsl(safe);
  const { h, s } = pick;
  const l = themeAccentL(pick.l, effective);

  // --accent keeps the pick's hue and saturation; only its lightness is bounded per theme.
  // Glow / deep variants still derive from a bounded base so extreme picks
  // (near-black, near-white) don't collapse into unusable shades.
  const baseS = accentBaseS(s);
  const baseL = effective === 'dark' ? clamp(l, 50, 66) : clamp(l, 40, 54);
  const glowL = effective === 'dark' ? clamp(baseL + 10, 58, 80) : clamp(baseL + 8, 48, 68);
  const deepL = effective === 'dark' ? clamp(baseL - 16, 22, 50) : clamp(baseL - 20, 14, 40);
  const deepS = baseS === 0 ? 0 : clamp(baseS + 5);

  const softAlpha       = effective === 'dark' ? 0.14 : 0.12;
  const glowShadowAlpha = accentShadowAlpha(effective);

  // Pick black-or-white text for the accent surface based on its luminance.
  // Keeps text legible across the full hue range - dark picks keep white text;
  // bright yellows/limes/cyans flip to black.
  const accentText = accentTextFor(h, s, pick.l, l);

  const root = document.documentElement.style;
  root.setProperty('--accent',             hslCss(h, s, l));
  root.setProperty('--accent-glow',        hslCss(h, baseS, glowL));
  root.setProperty('--accent-deep',        hslCss(h, deepS, deepL));
  root.setProperty('--accent-soft',        hslCss(h, s, l, softAlpha));
  root.setProperty('--accent-glow-shadow', hslCss(h, s, l, glowShadowAlpha));
  root.setProperty('--accent-text',        accentText);
  // Muted accent for a slider's "capped" fill zone; follows the accent hue.
  // hslCss (not color-mix) so it stays valid inside the track gradient on the
  // Chromium-83 Q60 panel.
  const dimS = clamp(baseS * 0.7);
  const dimL = effective === 'dark' ? clamp(glowL * 0.6, 26, 46) : clamp(glowL + 10, 62, 84);
  root.setProperty('--slider-fill-dim',    hslCss(h, dimS, dimL));
}
