import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTopicCallback } from '../../hooks/useMultiplexSocket';
import { useTranslation } from '../../lib/i18n';
import {
  DEFAULT_ACCENT, LANGUAGES, THEME_MODES, deriveAccentOnVars, deriveAccentVars, resolveTheme, syncedAppThemeMode,
  type Language, type ThemeMode,
} from '../../lib/settings';
import { fetchPreferences, type Preferences } from '../../api/profiles';
import { patchPanelDevice, type PanelDevicePatch, type PanelDeviceRecord } from '../../api/panel';
import { broadcastLayoutChanged } from '../engine/panelSync';
import type { PanelRecordState } from '../engine/usePanelRecord';
import {
  defaultBackgroundOpacityForMode,
  backdropHintFromUrl,
  normalizePanelBackgroundEffect,
  resolvePanelBackdrop,
  type PanelBackdrop,
  normalizePanelBackgroundFrost,
  normalizePanelBackgroundMode,
  normalizePanelBackgroundOpacity,
  normalizePanelBackgroundTemplate,
  normalizePanelBackgroundMediaOrder,
  normalizePanelSlideshowInterval,
  normalizePanelWidgetLabels,
  normalizePanelWidgetOpacity,
  normalizePanelWidgetPadding,
  panelBackgroundPair,
  panelBackgroundState,
  type PanelBackgroundMode,
  backgroundModeBeforeSkin,
  skinBackgroundHeld,
} from '../background/panelBackground';
import { useAnimateTemplates } from '../../hooks/useAnimateTemplates';
import { chooseBackgroundMode, pickSkin, selectBackgroundEffect } from './skinBackgroundSwitch';
import { themePatchFromState } from './themePatch';
import { gaugeGradientEquals, normalizeGaugeGradient, type GaugeGradientStop } from './gaugeGradient';
import { normalizeTextColorMode, type TextColorMode } from './textColor';
import { normalizePanelFont, panelFontVars, type PanelFont } from './panelFont';
import { applyPanelSkin, normalizeStoredSkin, panelSkinVars } from './panelSkin';
import { skinDef, type PanelSkinId } from '../skins/skins';
import { normalizeSkinOverrides, resetSkinOverride, setSkinBackground, setSkinOverride } from '../skins/skinOverrides';
import { saveAnimateTemplates } from '../../api/lighting';
import type { EffectState, EffectTemplateBundle } from '../../types/lighting';
import type { PanelSlideshowSettings, PanelThemeSettingsState, ResolvedPanelThemeMode } from '../editor/PanelThemeSettings';
import { isSingleWidgetSurface, panelFamilyDefaultWidgetPadding, panelLayoutSurface, surfaceDefaultsToAnimatedBackground, type PanelSurface } from '../types';
import { supportsDesktopWallpaper } from '../device/wiredPanel';

export type PanelThemeState = PanelThemeSettingsState;

/** Runs `send` for one value at a time; values that arrive meanwhile merge into one that follows. Failures are dropped. */
function serialSender<T>(send: (value: T) => Promise<unknown>, merge: (queued: T, next: T) => T): (value: T) => void {
  let busy = false;
  let queued: { value: T } | null = null;
  const run = (value: T): void => {
    busy = true;
    send(value).catch(() => {}).finally(() => {
      busy = false;
      if (!queued) return;
      const next = queued.value;
      queued = null;
      run(next);
    });
  };
  return value => {
    if (busy) queued = { value: queued ? merge(queued.value, value) : value };
    else run(value);
  };
}

/**
 * Whether `now` holds everything `ours` does, whatever the key order and whatever defaults it adds: the global
 * presets read back through mergeTemplates, which fills a slot's missing fields and params.
 */
export function stateCovers(now: unknown, ours: unknown): boolean {
  if (ours === null || typeof ours !== 'object') return Object.is(now, ours);
  if (now === null || typeof now !== 'object') return false;
  if (Array.isArray(ours)) return Array.isArray(now) && now.length === ours.length && ours.every((v, i) => stateCovers(now[i], v));
  if (Array.isArray(now)) return false;
  const have = now as Record<string, unknown>;
  return Object.entries(ours as Record<string, unknown>).every(([k, v]) => k in have && stateCovers(have[k], v));
}

/** One global preset slot of a background effect, as it was before an edit of its parameters. */
export interface TemplateSlotEdit {
  effect: string;
  index: number;
  state: EffectState;
}

/** What a page that keeps an undo history of the theme listens for. */
export interface PanelThemeHistory {
  /** A commit is about to write `keys` of the record; `before` is the theme as last settled. Not called when nothing would change. */
  beforePersist: (before: PanelThemeState, keys: string[]) => void;
  beforeTemplate: (slot: TemplateSlotEdit) => void;
  /** The record was read again: `first` for the load, else a read that may have been replaced from outside. */
  recordRead: (next: PanelThemeState, first: boolean) => void;
  /** A preset slot this page wrote was changed by something else (Lighting, another panel). */
  templateReplaced: () => void;
}

export function normalizePanelThemeMode(value?: string | null): ThemeMode {
  return THEME_MODES.includes(value as ThemeMode) ? value as ThemeMode : 'system';
}

export function normalizePanelDesktopSync(value?: boolean | null): boolean {
  return value !== false;
}

export function useResolvedPanelThemeMode(mode: ThemeMode): ResolvedPanelThemeMode {
  const [resolved, setResolved] = useState<ResolvedPanelThemeMode>(() => resolveTheme(mode));

  useEffect(() => {
    const update = () => setResolved(resolveTheme(mode));
    update();
    if (mode !== 'system' || typeof window === 'undefined') return;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    if (media.addEventListener) {
      media.addEventListener('change', update);
    } else {
      media.addListener(update);
    }
    return () => {
      if (media.removeEventListener) {
        media.removeEventListener('change', update);
      } else {
        media.removeListener(update);
      }
    };
  }, [mode]);

  return resolved;
}

export function useDocumentResolvedThemeMode(enabled: boolean): ResolvedPanelThemeMode {
  const readTheme = useCallback((): ResolvedPanelThemeMode => {
    if (typeof document === 'undefined') return 'dark';
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }, []);
  const [resolved, setResolved] = useState<ResolvedPanelThemeMode>(() => readTheme());

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return undefined;
    const update = () => setResolved(readTheme());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [enabled, readTheme]);

  return resolved;
}

export function buildEmbeddedPanelThemeVars(appAccentColor: string | undefined, resolvedThemeMode: ResolvedPanelThemeMode): CSSProperties {
  const accentVars = deriveAccentVars(appAccentColor || DEFAULT_ACCENT, resolvedThemeMode);
  const onVars = deriveAccentOnVars(appAccentColor || DEFAULT_ACCENT, resolvedThemeMode);
  return {
    ...accentVars,
    '--panel-card-bg': 'var(--surface)',
    '--panel-card-bg-opacity': '100%',
    '--panel-accent': accentVars['--accent'],
    '--panel-accent-glow': accentVars['--accent-glow'],
    '--panel-accent-soft': accentVars['--accent-soft'],
    '--panel-accent-shadow': accentVars['--accent-glow-shadow'],
    '--panel-accent-text': accentVars['--accent-text'],
    '--panel-accent-on': onVars['--accent-on'],
    '--panel-accent-on-text': onVars['--accent-on-text'],
  } as CSSProperties;
}

/** The hex the panel's --panel-accent family derives from. */
export function panelAccentColor(theme: PanelThemeState): string {
  const accentColor = theme.accentSyncWithDesktop
    ? theme.appAccentColor
    : theme.accentColor || theme.appAccentColor;
  return accentColor || DEFAULT_ACCENT;
}

export function buildPanelThemeVars(theme: PanelThemeState, resolvedThemeMode: ResolvedPanelThemeMode): CSSProperties {
  const accentVars = deriveAccentVars(panelAccentColor(theme), resolvedThemeMode);
  const onVars = deriveAccentOnVars(panelAccentColor(theme), resolvedThemeMode);
  // Widget surface alpha (user-controlled). .panel-card in tokens.scss applies
  // it via color-mix so only the background fades, not the contents. Live panels
  // fill from the OPAQUE surface variant (not the translucent --surface embedded
  // hosts use), so the slider is the sole transparency source and 100% is solid.
  const widgetOpacityPct = Math.round(normalizePanelWidgetOpacity(theme.widgetOpacity) * 100);
  const vars: Record<string, string> = {
    ...accentVars,
    '--panel-card-bg': 'var(--surface)',
    '--panel-card-fill': 'var(--panel-card-fill-opaque)',
    '--panel-card-bg-opacity': `${widgetOpacityPct}%`,
    '--panel-card-bg-alpha': String(widgetOpacityPct / 100),
    '--panel-accent': accentVars['--accent'],
    '--panel-accent-glow': accentVars['--accent-glow'],
    '--panel-accent-soft': accentVars['--accent-soft'],
    '--panel-accent-shadow': accentVars['--accent-glow-shadow'],
    '--panel-accent-text': accentVars['--accent-text'],
    '--panel-accent-on': onVars['--accent-on'],
    '--panel-accent-on-text': onVars['--accent-on-text'],
  };
  return { ...vars, ...panelFontVars(theme.font), ...panelSkinVars(theme, panelAccentColor(theme)) } as CSSProperties;
}

// Per-surface theme overrides applied at render time (persisted theme is
// never mutated). Single-widget surfaces (q-series) force labels off so the
// tile fills the canvas, and force widget blur off + opacity 0 so the tile
// floats clean over the background with no card chrome. The embedded desktop
// dashboard has no per-device theme record (INERT_PANEL_RECORD), so its
// widgetPadding never resolves past the initial default; this forces it to the
// slider's stock value as a surface-level default instead.
export function resolveEffectivePanelTheme(skinnedTheme: PanelThemeState, surface: PanelSurface): PanelThemeState {
  const baseTheme = applyPanelSkin(skinnedTheme);
  if (isSingleWidgetSurface(surface)) {
    return { ...baseTheme, widgetLabels: false, widgetOpacity: 0, widgetPadding: 0 };
  }
  if (surface === 'desktop') {
    return { ...baseTheme, widgetPadding: 100 };
  }
  return baseTheme;
}

// Panel browsers (kiosk Edge, iOS WKWebView, other tabs) have their own
// localStorage, so the desktop app's choice arrives with the preferences the
// theme hook already read.
const PREFS_RETRY_MS = [2000, 4000, 8000];

export function usePanelLanguageSync(enabled: boolean, prefs: Preferences | null) {
  const { language, setLanguage } = useTranslation();
  const next = prefs?.theme?.language;
  useEffect(() => {
    if (!enabled || typeof next !== 'string' || next === language) return;
    if (!(LANGUAGES as readonly string[]).includes(next)) return;
    setLanguage(next as Language);
  }, [enabled, next, language, setLanguage]);
}

/**
 * The panel's theme as the service describes it: desktop preferences supply
 * the sync sources (theme mode, accent), the device record everything
 * per-panel. Both may be absent, in which case every field takes its default.
 * A simulator record carries no capabilities, so its family comes from the caller.
 */
export function buildPanelTheme(prefs: Preferences | null, record: PanelDeviceRecord | null, fallbackFamily?: string): PanelThemeState {
  const t = prefs?.theme;
  const r = record;
  const family = r?.capabilities?.family ?? fallbackFamily;
  const surface = r?.capabilities?.surface as PanelSurface;
  // Card defaults follow the layout (Widget size); the background default follows the glass.
  const single = isSingleWidgetSurface(panelLayoutSurface(surface, r?.capabilities?.family, r?.widgetSize));
  // Back-compat: seed the active shader's preset from the legacy scalar when
  // the per-shader map does not carry it.
  const effect = normalizePanelBackgroundEffect(r?.backgroundEffect);
  const templates: Record<string, number> = { ...(r?.backgroundTemplates ?? {}) };
  if (templates[effect] === undefined) {
    templates[effect] = normalizePanelBackgroundTemplate(r?.backgroundTemplate);
  }
  const bgMode: PanelBackgroundMode = r?.backgroundMode == null && surfaceDefaultsToAnimatedBackground(surface)
    ? 'shader'
    : normalizePanelBackgroundMode(r?.backgroundMode);
  const backdrop = resolvePanelBackdrop(
    r?.backdrop,
    supportsDesktopWallpaper((r?.capabilities?.surface ?? '') as PanelSurface, !!r?.displayId),
  );
  const skin = normalizeStoredSkin(r?.skin);
  return {
    appThemeMode: normalizePanelThemeMode(t?.themeMode),
    appResolvedThemeMode: t?.resolvedThemeMode === 'dark' || t?.resolvedThemeMode === 'light'
      ? t.resolvedThemeMode : '',
    themeSyncWithDesktop: normalizePanelDesktopSync(r?.themeSyncWithDesktop),
    themeMode: normalizePanelThemeMode(r?.themeMode),
    appAccentColor: t?.accentColor || DEFAULT_ACCENT,
    accentSyncWithDesktop: normalizePanelDesktopSync(r?.accentSyncWithDesktop),
    accentColor: r?.accentColor ?? '',
    backgroundColor: r?.backgroundColor ?? '',
    backgroundColorLight: r?.backgroundColorLight ?? '',
    backgroundMode: bgMode,
    backgroundModeBefore: backgroundModeBeforeSkin(r?.backgroundMode),
    backgroundHeld: skinBackgroundHeld(r?.backgroundMode),
    backgroundEffect: effect,
    backgroundTemplate: normalizePanelBackgroundTemplate(templates[effect]),
    backgroundTemplates: templates,
    // No stored opacity: full strength in every mode (see
    // defaultBackgroundOpacityForMode, which keeps the per-mode seam), and
    // likewise under a non-theme backdrop, which must stay opaque so
    // see-through never inherits a shader/media dim.
    backgroundOpacity: r?.backgroundOpacity == null
      ? (backdrop !== 'theme' ? 1 : defaultBackgroundOpacityForMode(bgMode))
      : normalizePanelBackgroundOpacity(r.backgroundOpacity),
    backdrop,
    backgroundEffectState: panelBackgroundState(effect, normalizePanelBackgroundTemplate(templates[effect])),
    backgroundMediaId: r?.backgroundMediaId ?? null,
    backgroundMediaType: r?.backgroundMediaType ?? null,
    backgroundMediaAlpha: r?.backgroundMediaAlpha ?? false,
    backgroundSlideshow: r?.backgroundMediaSlideshow === true,
    backgroundSlideshowInterval: normalizePanelSlideshowInterval(r?.backgroundMediaInterval),
    backgroundSlideshowShuffle: r?.backgroundMediaShuffle === true,
    backgroundSlideshowFinishVideos: r?.backgroundMediaFinishVideos !== false,
    backgroundMediaOrder: normalizePanelBackgroundMediaOrder(r?.backgroundMediaOrder),
    backgroundFrost: normalizePanelBackgroundFrost(r?.backgroundFrostLevel),
    immersiveBackdrop: r?.immersiveBackdrop !== false,
    widgetOpacity: r?.widgetOpacity == null && single ? 0 : normalizePanelWidgetOpacity(r?.widgetOpacity),
    widgetLabels: normalizePanelWidgetLabels(r?.widgetLabels),
    fitToSpace: r?.fitToSpace === true,
    widgetPadding: r?.widgetPadding == null && single ? 0 : normalizePanelWidgetPadding(r?.widgetPadding, panelFamilyDefaultWidgetPadding(family)),
    textColorMode: normalizeTextColorMode(r?.textColorMode),
    textColor: r?.textColor ?? '',
    font: normalizePanelFont(r?.font),
    skin,
    skinOverrides: normalizeSkinOverrides(r?.skinOverrides),
    gaugeGradient: normalizeGaugeGradient(r?.gaugeGradient),
  };
}

/**
 * Desktop preferences, retried until they arrive and refreshed on the `prefs`
 * topic. A failed read keeps the last good copy: the panel must not snap back
 * to defaults because one request timed out.
 */
export function usePanelPreferences(enabled: boolean): Preferences | null {
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attempt = useRef(0);
  const generation = useRef(0);

  const load = useCallback(() => {
    if (!enabled) return;
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    const mine = ++generation.current;
    const retryLater = () => {
      if (mine !== generation.current) return;
      const delay = PREFS_RETRY_MS[Math.min(attempt.current++, PREFS_RETRY_MS.length - 1)];
      retryTimer.current = setTimeout(load, delay);
    };
    void fetchPreferences().then(next => {
      if (mine !== generation.current) return;
      if (next) {
        attempt.current = 0;
        setPrefs(next);
        return;
      }
      retryLater();
    }).catch(retryLater);
  }, [enabled]);

  useEffect(() => {
    load();
    return () => {
      if (retryTimer.current) {
        clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }
    };
  }, [load]);
  useTopicCallback('prefs', enabled, load);

  return prefs;
}

// Panel theme/visual settings are PER-PANEL on the device record
// (/panel/devices/{deviceId}), alongside the widget layout - NOT in shared
// `prefs.panel`. `deviceId` selects which panel's settings, so editing the Q60
// never touches the Y70. The only cross-surface link is the desktop app theme
// (`prefs.theme`), the sync source for theme-mode + accent when sync is on.

export function usePanelTheme(
  recordState: PanelRecordState,
  deviceId: string | null | undefined,
  enabled = true,
  persist = true,
  history?: PanelThemeHistory,
  fallbackFamily?: string,
) {
  const { record, loaded: recordLoaded } = recordState;
  const prefs = usePanelPreferences(enabled);
  const [theme, setTheme] = useState<PanelThemeState>(() => {
    const base = buildPanelTheme(null, null);
    const hint = backdropHintFromUrl();
    return hint && hint !== 'theme' ? { ...base, backdrop: hint, backgroundOpacity: 1 } : base;
  });
  const resolvedMode = useResolvedPanelThemeMode(
    theme.themeSyncWithDesktop
      ? syncedAppThemeMode(theme.appThemeMode, theme.appResolvedThemeMode)
      : theme.themeMode,
  );
  const resolvedModeRef = useRef<ResolvedPanelThemeMode>(resolvedMode);
  useEffect(() => { resolvedModeRef.current = resolvedMode; }, [resolvedMode]);
  const themeRef = useRef(theme);
  // The theme as last committed or loaded, kept apart from themeRef because a
  // live preview moves themeRef before the commit that an undo must undo.
  const settledRef = useRef(theme);
  const previewingRef = useRef(false);
  const historyRef = useRef(history);
  historyRef.current = history;
  const recordReadOnce = useRef(false);
  // Theme writes of ours that have not come back: a record read meanwhile still shows the theme from before them.
  const themeWritesInFlight = useRef(0);
  // The preset slots this page wrote: the state written (the global presets show it only after their refresh), and
  // every state that is ours, so a different one at the slot is a change from outside.
  const templateWrites = useRef(new Map<string, { written: EffectState; ours: EffectState[] }>());
  useEffect(() => {
    themeRef.current = theme;
    if (!previewingRef.current) settledRef.current = theme;
  }, [theme]);

  // Universal preset source for the background. The wallpaper renders the global
  // Templates slot for the per-panel selection, and editing a background preset
  // writes here - so it stays in lockstep with the LED lighting and every panel.
  const { templates: globalTemplates } = useAnimateTemplates(enabled);
  const globalTemplatesRef = useRef(globalTemplates);
  useEffect(() => { globalTemplatesRef.current = globalTemplates; }, [globalTemplates]);
  // Live wallpaper preview while editing a slider; cleared whenever the global
  // presets refresh (the committed look has landed, or another surface edited it).
  const [draftBackgroundState, setDraftBackgroundState] = useState<EffectState | null>(null);
  useEffect(() => { setDraftBackgroundState(null); }, [globalTemplates]);

  useEffect(() => {
    if (!recordLoaded) return;
    previewingRef.current = false;
    const rebuilt = buildPanelTheme(prefs, record, fallbackFamily);
    if (themeWritesInFlight.current === 0 || !recordReadOnce.current) historyRef.current?.recordRead(rebuilt, !recordReadOnce.current);
    recordReadOnce.current = true;
    setTheme(rebuilt);
  }, [prefs, record, recordLoaded, fallbackFamily]);

  // `persist=false` (e.g. simulator) or a missing deviceId keeps changes
  // local-only (preview reacts, no write). Writes go to THIS panel's device
  // record only.
  // One theme write at a time, the latest queued (patches merged), so the record ends on the last value even when
  // requests would otherwise arrive out of order.
  const sendThemePatch = useMemo(() => (deviceId
    ? serialSender<PanelDevicePatch>(
      patch => {
        themeWritesInFlight.current++;
        return patchPanelDevice(deviceId, patch)
          .then(() => broadcastLayoutChanged())
          .finally(() => { themeWritesInFlight.current--; });
      },
      (queued, next) => ({ ...queued, ...next }),
    )
    : () => {}), [deviceId]);
  // Each save carries the whole preset dict, so the ref the next one builds on takes what was saved at once: the
  // lighting refresh that confirms it lands later, and a second write built on the old dict would undo the first.
  const saveTemplates = useMemo(() => {
    const send = serialSender<Record<string, EffectTemplateBundle>>(next => saveAnimateTemplates(next), (_queued, next) => next);
    return (next: Record<string, EffectTemplateBundle>) => {
      globalTemplatesRef.current = next;
      send(next);
    };
  }, []);

  const persistPatch = useCallback((patch: PanelDevicePatch) => {
    if (!persist || !deviceId) return;
    const settled = settledRef.current;
    const was = themePatchFromState(settled) as Record<string, unknown>;
    const keys = Object.keys(patch);
    // A commit that writes what is already there is no edit to undo.
    if (keys.some(key => JSON.stringify((patch as Record<string, unknown>)[key]) !== JSON.stringify(was[key]))) {
      historyRef.current?.beforePersist(settled, keys);
    }
    previewingRef.current = false;
    sendThemePatch(patch);
  }, [persist, deviceId, sendThemePatch]);

  const commitThemeSync = useCallback((synced: boolean) => {
    setTheme(prev => ({ ...prev, themeSyncWithDesktop: synced }));
    persistPatch({ themeSyncWithDesktop: synced });
  }, [persistPatch]);

  const commitThemeMode = useCallback((mode: ThemeMode) => {
    const nextMode = normalizePanelThemeMode(mode);
    setTheme(prev => ({ ...prev, themeMode: nextMode }));
    persistPatch({ themeMode: nextMode });
  }, [persistPatch]);

  // One write that leaves desktop sync and pins a concrete mode.
  const commitThemeModePinned = useCallback((mode: ThemeMode) => {
    const nextMode = normalizePanelThemeMode(mode);
    setTheme(prev => ({ ...prev, themeSyncWithDesktop: false, themeMode: nextMode }));
    persistPatch({ themeSyncWithDesktop: false, themeMode: nextMode });
  }, [persistPatch]);

  const commitAccentSync = useCallback((synced: boolean) => {
    const current = themeRef.current;
    const nextAccent = !synced && !current.accentColor
      ? current.appAccentColor || DEFAULT_ACCENT
      : current.accentColor;
    setTheme(prev => ({
      ...prev,
      accentSyncWithDesktop: synced,
      accentColor: !synced && !prev.accentColor ? prev.appAccentColor || DEFAULT_ACCENT : prev.accentColor,
    }));
    persistPatch({
      accentSyncWithDesktop: synced,
      ...(!synced ? { accentColor: nextAccent || DEFAULT_ACCENT } : {}),
    });
  }, [persistPatch]);

  // Stores one field in the active skin's entry and sends the whole map.
  const writeSkinOverride = useCallback((field: 'accent' | 'font', value: string) => {
    const cur = themeRef.current;
    if (!cur.skin) return;
    const next = setSkinOverride(cur.skinOverrides, cur.skin, field, value);
    setTheme(prev => ({ ...prev, skinOverrides: next }));
    persistPatch({ skinOverrides: next });
  }, [persistPatch]);

  // Reset also returns the background to Skin, the default every skin starts from.
  const resetSkin = useCallback(() => {
    const cur = themeRef.current;
    if (!cur.skin) return;
    const change = chooseBackgroundMode({ ...cur, skinOverrides: resetSkinOverride(cur.skinOverrides, cur.skin) }, 'skin');
    setTheme(prev => ({ ...prev, ...change.theme }));
    persistPatch(change.patch);
  }, [persistPatch]);

  const commitAccent = useCallback((hex: string) => {
    if (themeRef.current.skin) {
      writeSkinOverride('accent', hex);
      return;
    }
    setTheme(prev => ({ ...prev, accentColor: hex }));
    persistPatch({ accentColor: hex });
  }, [persistPatch, writeSkinOverride]);

  const commitBackground = useCallback((hex: string) => {
    // Set both slots from the same column so dark/light stay in the picked hue
    // family; custom hex uses the same value for both (no counterpart).
    const { dark, light } = panelBackgroundPair(hex);
    setTheme(prev => ({ ...prev, backgroundColor: dark, backgroundColorLight: light }));
    persistPatch({ backgroundColor: dark, backgroundColorLight: light });
  }, [persistPatch]);

  // Entering Skin remembers the backdrop, frost and opacity it replaces; picking another mode gives them back.
  const commitBackgroundMode = useCallback((mode: PanelBackgroundMode) => {
    const change = chooseBackgroundMode(themeRef.current, mode);
    setTheme(prev => ({ ...prev, ...change.theme }));
    persistPatch(change.patch);
  }, [persistPatch]);

  const commitBackdrop = useCallback((backdrop: PanelBackdrop) => {
    setTheme(prev => ({ ...prev, backdrop }));
    persistPatch({ backdrop });
  }, [persistPatch]);

  // Effect / template are the per-panel SELECTION (which universal preset this
  // panel points at). Persisted on the device record; clear the draft so the
  // newly-selected slot's global look shows.
  const commitBackgroundEffect = useCallback((effect: string) => {
    const nextEffect = normalizePanelBackgroundEffect(effect);
    setDraftBackgroundState(null);
    const cur = themeRef.current;
    if (cur.backgroundEffect === nextEffect) return;
    // Switch to this panel's REMEMBERED preset for that shader (default 0) - the
    // selection is per-panel, per-shader, so switching never resets it.
    const selection = selectBackgroundEffect(cur.backgroundTemplates, nextEffect);
    const skinned = cur.skin && cur.backgroundMode === 'shader'
      ? { skinOverrides: setSkinBackground(cur.skinOverrides, cur.skin, 'shader', nextEffect) }
      : {};
    setTheme(prev => ({ ...prev, ...selection, ...skinned }));
    persistPatch({ ...selection, ...skinned });
  }, [persistPatch]);

  const commitBackgroundTemplate = useCallback((template: number) => {
    const nextTemplate = normalizePanelBackgroundTemplate(template);
    setDraftBackgroundState(null);
    const effect = themeRef.current.backgroundEffect;
    // Record the choice for THIS shader on this panel; send the whole map.
    const nextTemplates = { ...themeRef.current.backgroundTemplates, [effect]: nextTemplate };
    setTheme(prev => ({ ...prev, backgroundTemplate: nextTemplate, backgroundTemplates: nextTemplates }));
    persistPatch({ backgroundTemplate: nextTemplate, backgroundTemplates: nextTemplates });
  }, [persistPatch]);

  const noteTemplateWrite = useCallback((effect: string, index: number, before: EffectState, written: EffectState) => {
    const key = `${effect}:${index}`;
    const ours = templateWrites.current.get(key)?.ours ?? [];
    templateWrites.current.set(key, { written, ours: [...ours, before, written] });
  }, []);
  // The slot as this page left it, which the global presets show only after their refresh.
  const getTemplateState = useCallback((effect: string, index: number) => (
    templateWrites.current.get(`${effect}:${index}`)?.written ?? globalTemplatesRef.current[effect]?.slots[index]
  ), []);
  // A slot of ours that now holds a state we never wrote was edited from outside: undoing our edit would undo theirs.
  useEffect(() => {
    for (const [key, { ours }] of templateWrites.current) {
      const [effect, index] = [key.slice(0, key.lastIndexOf(':')), Number(key.slice(key.lastIndexOf(':') + 1))];
      const now = globalTemplates[effect]?.slots[index];
      if (now && !ours.some(state => stateCovers(now, state))) {
        templateWrites.current.delete(key);
        historyRef.current?.templateReplaced();
      }
    }
  }, [globalTemplates]);

  // Editing the background preset's params writes the UNIVERSAL slot (global
  // Templates) - so it also moves the LEDs when this is the live preset. The
  // draft shows it live until the global refresh lands.
  const commitBackgroundEffectState = useCallback((state: EffectState) => {
    const { backgroundEffect: effect, backgroundTemplate: template } = themeRef.current;
    const gt = globalTemplatesRef.current;
    const bundle = gt[effect];
    if (!bundle) return;
    const slots = bundle.slots.slice();
    const index = Math.min(Math.max(template, 0), slots.length - 1);
    const before = templateWrites.current.get(`${effect}:${index}`)?.written ?? slots[index];
    historyRef.current?.beforeTemplate({ effect, index, state: before });
    noteTemplateWrite(effect, index, before, state);
    slots[index] = state;
    setDraftBackgroundState(state);
    saveTemplates({ ...gt, [effect]: { ...bundle, slots } });
  }, [noteTemplateWrite, saveTemplates]);

  const commitBackgroundOpacity = useCallback((opacity: number) => {
    const nextOpacity = normalizePanelBackgroundOpacity(opacity);
    setTheme(prev => ({ ...prev, backgroundOpacity: nextOpacity }));
    persistPatch({ backgroundOpacity: nextOpacity });
  }, [persistPatch]);

  const commitBackgroundMedia = useCallback((mediaId: string | null, type: 'static' | 'animated' | null, alpha = false) => {
    // Picking media shows it: the theme backdrop and media mode ride in the same patch, since a wallpaper or desktop backdrop hides the theme background. Only a surface that offers the backdrop choice ever holds a non-theme one.
    // Under a skin the mode change goes through chooseBackgroundMode so the pre-skin hold and the skin's memory stay intact.
    const change = mediaId ? chooseBackgroundMode(themeRef.current, 'media') : { theme: {}, patch: {} };
    const toTheme = mediaId && (change.theme.backdrop ?? themeRef.current.backdrop) !== 'theme' ? { backdrop: 'theme' as const } : {};
    setTheme(prev => ({ ...prev, ...change.theme, ...toTheme, backgroundMediaId: mediaId, backgroundMediaType: type, backgroundMediaAlpha: alpha }));
    // The service patch-merge ignores a JSON null (means "no change"); an empty
    // string clears the field via NullIfEmpty, same as the other theme fields.
    persistPatch({ ...change.patch, ...toTheme, backgroundMediaId: mediaId ?? '', backgroundMediaType: type ?? '', backgroundMediaAlpha: alpha });
  }, [persistPatch]);

  // One patch for the slideshow group so a toggle + interval edit is a single
  // record write and a single panel refetch.
  const commitBackgroundSlideshow = useCallback((patch: Partial<PanelSlideshowSettings>) => {
    const next: Partial<PanelSlideshowSettings> = { ...patch };
    if (next.interval !== undefined) next.interval = normalizePanelSlideshowInterval(next.interval);
    setTheme(prev => ({
      ...prev,
      ...(next.enabled !== undefined ? { backgroundSlideshow: next.enabled } : {}),
      ...(next.interval !== undefined ? { backgroundSlideshowInterval: next.interval } : {}),
      ...(next.shuffle !== undefined ? { backgroundSlideshowShuffle: next.shuffle } : {}),
      ...(next.finishVideos !== undefined ? { backgroundSlideshowFinishVideos: next.finishVideos } : {}),
    }));
    persistPatch({
      ...(next.enabled !== undefined ? { backgroundMediaSlideshow: next.enabled } : {}),
      ...(next.interval !== undefined ? { backgroundMediaInterval: next.interval } : {}),
      ...(next.shuffle !== undefined ? { backgroundMediaShuffle: next.shuffle } : {}),
      ...(next.finishVideos !== undefined ? { backgroundMediaFinishVideos: next.finishVideos } : {}),
    });
  }, [persistPatch]);

  const commitBackgroundMediaOrder = useCallback((ids: string[]) => {
    setTheme(prev => ({ ...prev, backgroundMediaOrder: ids }));
    persistPatch({ backgroundMediaOrder: ids });
  }, [persistPatch]);

  const commitBackgroundFrost = useCallback((percent: number) => {
    const next = normalizePanelBackgroundFrost(percent);
    setTheme(prev => ({ ...prev, backgroundFrost: next }));
    persistPatch({ backgroundFrostLevel: next });
  }, [persistPatch]);

  const commitWidgetOpacity = useCallback((opacity: number) => {
    const nextOpacity = normalizePanelWidgetOpacity(opacity);
    setTheme(prev => ({ ...prev, widgetOpacity: nextOpacity }));
    persistPatch({ widgetOpacity: nextOpacity });
  }, [persistPatch]);

  const commitImmersiveBackdrop = useCallback((enabled: boolean) => {
    setTheme(prev => ({ ...prev, immersiveBackdrop: enabled }));
    persistPatch({ immersiveBackdrop: enabled });
  }, [persistPatch]);

  const commitWidgetLabels = useCallback((enabled: boolean) => {
    const next = normalizePanelWidgetLabels(enabled);
    setTheme(prev => ({ ...prev, widgetLabels: next }));
    persistPatch({ widgetLabels: next });
  }, [persistPatch]);

  const commitFitToSpace = useCallback((enabled: boolean) => {
    setTheme(prev => ({ ...prev, fitToSpace: enabled }));
    persistPatch({ fitToSpace: enabled });
  }, [persistPatch]);

  const commitWidgetPadding = useCallback((percent: number) => {
    const next = normalizePanelWidgetPadding(percent);
    setTheme(prev => ({ ...prev, widgetPadding: next }));
    persistPatch({ widgetPadding: next });
  }, [persistPatch]);

  const commitTextColorMode = useCallback((mode: TextColorMode) => {
    setTheme(prev => ({ ...prev, textColorMode: mode }));
    persistPatch({ textColorMode: mode });
  }, [persistPatch]);

  const commitTextColor = useCallback((hex: string) => {
    setTheme(prev => ({ ...prev, textColor: hex }));
    persistPatch({ textColor: hex });
  }, [persistPatch]);

  const commitFont = useCallback((font: PanelFont | null) => {
    if (themeRef.current.skin) {
      writeSkinOverride('font', font ?? skinDef(themeRef.current.skin)?.font ?? '');
      return;
    }
    setTheme(prev => ({ ...prev, font }));
    persistPatch({ font: font ?? '' });
  }, [persistPatch, writeSkinOverride]);

  const commitSkin = useCallback((skin: PanelSkinId | null) => {
    const change = pickSkin(themeRef.current, skin);
    if (change.theme.backgroundEffect !== undefined) setDraftBackgroundState(null);
    setTheme(prev => ({ ...prev, ...change.theme }));
    persistPatch(change.patch);
  }, [persistPatch]);

  // A live edit that has not committed yet: it must not become the settled theme.
  const previewTheme = useCallback((update: (prev: PanelThemeState) => PanelThemeState) => {
    previewingRef.current = true;
    setTheme(update);
  }, []);

  const previewGaugeGradient = useCallback((stops: readonly GaugeGradientStop[]) => {
    previewTheme(prev => ({ ...prev, gaugeGradient: normalizeGaugeGradient(stops) }));
  }, [previewTheme]);

  // Puts a stored theme back and writes the fields `keys` name. The desktop-sourced fields stay as they are now:
  // they come from preferences, not from this panel's record.
  const restoreTheme = useCallback((snapshot: PanelThemeState, keys: readonly string[]) => {
    const cur = themeRef.current;
    const next: PanelThemeState = {
      ...snapshot,
      appThemeMode: cur.appThemeMode,
      appResolvedThemeMode: cur.appResolvedThemeMode,
      appAccentColor: cur.appAccentColor,
    };
    previewingRef.current = false;
    setDraftBackgroundState(null);
    setTheme(next);
    if (persist && deviceId) {
      const all = themePatchFromState(next) as Record<string, unknown>;
      const patch = Object.fromEntries(keys.filter(key => key in all).map(key => [key, all[key]])) as PanelDevicePatch;
      sendThemePatch(patch);
    }
  }, [persist, deviceId, sendThemePatch]);

  // The global preset slot `slot` names, put back as it was; the same write the edit made.
  const restoreTemplate = useCallback((slot: TemplateSlotEdit) => {
    const gt = globalTemplatesRef.current;
    const bundle = gt[slot.effect];
    if (!bundle) return;
    const slots = bundle.slots.slice();
    noteTemplateWrite(slot.effect, slot.index, getTemplateState(slot.effect, slot.index) ?? slot.state, slot.state);
    slots[slot.index] = slot.state;
    setDraftBackgroundState(slot.state);
    saveTemplates({ ...gt, [slot.effect]: { ...bundle, slots } });
  }, [noteTemplateWrite, getTemplateState, saveTemplates]);

  const getSettledTheme = useCallback(() => settledRef.current, []);

  const commitGaugeGradient = useCallback((stops: readonly GaugeGradientStop[]) => {
    const next = normalizeGaugeGradient(stops);
    const unchanged = gaugeGradientEquals(themeRef.current.gaugeGradient, next);
    if (!unchanged) setTheme(prev => ({ ...prev, gaugeGradient: next }));
    persistPatch({ gaugeGradient: next });
    // A preview already showed it: nothing re-renders, so the settled theme is taken here, after the history read the old one.
    if (unchanged) settledRef.current = themeRef.current;
  }, [persistPatch]);

  // The background's live render state: a draft while editing, else the global
  // preset slot for the per-panel selection.
  const backgroundEffectState = draftBackgroundState
    ?? panelBackgroundState(theme.backgroundEffect, theme.backgroundTemplate, globalTemplates[theme.backgroundEffect] ?? null);

  return {
    theme: { ...theme, backgroundEffectState },
    commitThemeSync,
    commitThemeMode,
    commitThemeModePinned,
    commitAccentSync,
    restoreTheme,
    restoreTemplate,
    getTemplateState,
    getSettledTheme,
    previewAccent: (hex: string) => previewTheme(prev => (prev.skin ? { ...prev, skinOverrides: { ...prev.skinOverrides, [prev.skin]: { ...prev.skinOverrides[prev.skin], accent: hex } } } : { ...prev, accentColor: hex })),
    commitAccent,
    previewBackground: (hex: string) => previewTheme(prev => (
      resolvedModeRef.current === 'light'
        ? { ...prev, backgroundColorLight: hex }
        : { ...prev, backgroundColor: hex }
    )),
    commitBackground,
    commitBackgroundMode,
    commitBackdrop,
    commitBackgroundEffect,
    commitBackgroundTemplate,
    previewBackgroundEffectState: (state: EffectState) => setDraftBackgroundState(state),
    commitBackgroundEffectState,
    previewBackgroundOpacity: (opacity: number) => previewTheme(prev => (
      { ...prev, backgroundOpacity: normalizePanelBackgroundOpacity(opacity) }
    )),
    commitBackgroundOpacity,
    commitBackgroundMedia,
    commitBackgroundSlideshow,
    commitBackgroundMediaOrder,
    previewBackgroundFrost: (percent: number) => previewTheme(prev => (
      { ...prev, backgroundFrost: normalizePanelBackgroundFrost(percent) }
    )),
    commitBackgroundFrost,
    commitImmersiveBackdrop,
    previewWidgetOpacity: (opacity: number) => previewTheme(prev => (
      { ...prev, widgetOpacity: normalizePanelWidgetOpacity(opacity) }
    )),
    commitWidgetOpacity,
    commitWidgetLabels,
    commitFitToSpace,
    previewWidgetPadding: (percent: number) => previewTheme(prev => (
      { ...prev, widgetPadding: normalizePanelWidgetPadding(percent) }
    )),
    commitWidgetPadding,
    commitTextColorMode,
    previewTextColor: (hex: string) => previewTheme(prev => ({ ...prev, textColor: hex })),
    commitTextColor,
    commitFont,
    commitSkin,
    resetSkin,
    previewGaugeGradient,
    commitGaugeGradient,
    prefs,
  };
}
