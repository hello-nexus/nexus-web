import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAccentSourceKnown, UiSettingsProvider, useIgnoredComponents, useUiSettings, type UiSettingsContextValue } from './useUiSettings';
import { applyThemeMode, getDefaultSettings, setHostThemeMode } from '../lib/settings';

// Capture the 'prefs' topic callback and stub the network so the test can drive
// a server echo by hand. vi.hoisted keeps the holder reachable from the hoisted
// vi.mock factories.
const h = vi.hoisted(() => ({
  prefsCb: null as null | (() => void),
  fetchPreferences: vi.fn(),
  savePreferences: vi.fn(),
  // Stable identity: a fresh fn each render would change reload()'s deps and
  // spin the mount effect into an infinite re-render loop.
  setLanguage: vi.fn(),
}));

vi.mock('./useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, enabled: boolean, cb: () => void) => {
    if (topic === 'prefs' && enabled) h.prefsCb = cb;
  },
}));
vi.mock('../api/profiles', async (orig) => ({
  ...(await orig<typeof import('../api/profiles')>()),
  fetchPreferences: h.fetchPreferences,
  savePreferences: h.savePreferences,
}));
vi.mock('../lib/settings', async (orig) => ({
  ...(await orig<typeof import('../lib/settings')>()),
  applyThemeMode: vi.fn(),
  applyAccentColor: vi.fn(),
  applyBackgroundMode: vi.fn(),
}));
vi.mock('../lib/i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k, setLanguage: h.setLanguage }),
}));

const prefs = (themeMode: string) => ({
  theme: { themeMode, accentColor: '#7c5cff', language: 'en' },
});

const captured: { ctx: UiSettingsContextValue | null; ignore: ReturnType<typeof useIgnoredComponents> | null } = { ctx: null, ignore: null };
function Consumer() {
  captured.ctx = useUiSettings();
  captured.ignore = useIgnoredComponents();
  return null;
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  h.prefsCb = null;
  captured.ctx = null;
  captured.ignore = null;
  localStorage.clear();
});

describe('useIgnoredComponents', () => {
  const flush = () => act(async () => { await Promise.resolve(); });
  const serverPrefs = (ignoredComponents?: string[]) => ({
    theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' },
    diagnostics: ignoredComponents ? { ignoredComponents } : {},
  });

  it('hydrates from preferences.diagnostics.ignoredComponents and defaults to nothing ignored', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs(['storage:Z52AFCNF']));
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    expect(captured.ignore!.isIgnored('storage:Z52AFCNF')).toBe(true);
    expect(captured.ignore!.isIgnored('storage:other')).toBe(false);
  });

  it('toggle appends, then removes, and posts the whole list under diagnostics', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();
    expect(captured.ignore!.isIgnored('cooling:pump-1')).toBe(false);

    await act(async () => { captured.ignore!.toggle('cooling:pump-1'); });
    expect(captured.ignore!.isIgnored('cooling:pump-1')).toBe(true);
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });
    expect(h.savePreferences).toHaveBeenCalledWith({ diagnostics: { ignoredComponents: ['cooling:pump-1'] } }, undefined);

    await act(async () => { captured.ignore!.toggle('cooling:pump-1'); });
    expect(captured.ignore!.isIgnored('cooling:pump-1')).toBe(false);
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });
    expect(h.savePreferences).toHaveBeenLastCalledWith({ diagnostics: { ignoredComponents: [] } }, undefined);
  });

  it('is a no-op outside a provider', () => {
    // Consumer also calls useUiSettings, which throws providerless by design.
    function IgnoreOnly() {
      captured.ignore = useIgnoredComponents();
      return null;
    }
    render(<IgnoreOnly />);
    expect(captured.ignore!.isIgnored('gpu:0')).toBe(false);
    expect(() => captured.ignore!.toggle('gpu:0')).not.toThrow();
  });
});

describe('UiSettingsProvider - prefs-topic reload', () => {
  // Regression: toggling the theme in-app made two /preferences writes -
  // themeMode (debounced) and resolvedThemeMode (immediate, via
  // ResolvedThemeSync). The immediate write's 'prefs' echo re-hydrated before
  // the debounced themeMode write landed, re-applying the stale (pre-toggle)
  // theme: the visible flicker. reload() now skips the round-trip while a local
  // write is pending.
  // Real timers throughout: faking them deadlocks React's act() scheduler. The
  // debounce is short (250ms), so a real wait is cheap.
  const flush = () => act(async () => { await Promise.resolve(); });

  it('ignores a prefs echo while a local theme write is pending, resumes after it flushes', async () => {
    h.fetchPreferences.mockResolvedValue(prefs('dark'));
    h.savePreferences.mockResolvedValue(undefined);

    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();
    // Mount hydrate fetched once.
    expect(h.fetchPreferences).toHaveBeenCalledTimes(1);

    // User toggles to light: optimistic apply + a pending debounced server write.
    await act(async () => { captured.ctx!.update({ themeMode: 'light' }); });
    expect(vi.mocked(applyThemeMode)).toHaveBeenLastCalledWith('light');
    const fetchCalls = h.fetchPreferences.mock.calls.length;
    const applyCalls = vi.mocked(applyThemeMode).mock.calls.length;

    // A 'prefs' echo of our own write arrives while the server is still stale.
    h.fetchPreferences.mockResolvedValue(prefs('dark'));
    await act(async () => { h.prefsCb?.(); });
    await flush();

    // Guard held: no re-fetch and no theme re-apply (so no revert to dark).
    expect(h.fetchPreferences).toHaveBeenCalledTimes(fetchCalls);
    expect(vi.mocked(applyThemeMode)).toHaveBeenCalledTimes(applyCalls);

    // Debounce flushes → writeTimer clears → a later echo reloads normally.
    h.fetchPreferences.mockResolvedValue(prefs('light'));
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });
    await act(async () => { h.prefsCb?.(); });
    await flush();
    expect(h.fetchPreferences).toHaveBeenCalledTimes(fetchCalls + 1);
  });
});

describe('UiSettingsProvider - host theme', () => {
  const flush = () => act(async () => { await Promise.resolve(); });
  const withHost = (host: string) => ({
    theme: { themeMode: 'system', accentColor: '#7c5cff', language: 'en', resolvedThemeMode: host },
  });
  const mount = (manageDom: boolean) => act(async () => {
    render(
      <UiSettingsProvider serviceOnline manageDom={manageDom}>
        <Consumer />
      </UiSettingsProvider>,
    );
  });

  afterEach(() => { setHostThemeMode(''); });

  it('exposes the host theme and re-applies the dashboard theme when a prefs push changes it', async () => {
    h.fetchPreferences.mockResolvedValue(withHost('light'));
    await mount(true);
    await flush();
    expect(captured.ctx!.settings.hostThemeMode).toBe('light');
    const applyCalls = vi.mocked(applyThemeMode).mock.calls.length;

    h.fetchPreferences.mockResolvedValue(withHost('dark'));
    await act(async () => { h.prefsCb?.(); });
    await flush();
    expect(captured.ctx!.settings.hostThemeMode).toBe('dark');
    expect(vi.mocked(applyThemeMode).mock.calls.length).toBe(applyCalls + 1);
    expect(vi.mocked(applyThemeMode)).toHaveBeenLastCalledWith('system');
  });

  it('a panel provider (manageDom off) exposes the value but never records the page-global host theme', async () => {
    h.fetchPreferences.mockResolvedValue(withHost('light'));
    await mount(false);
    await flush();
    expect(captured.ctx!.settings.hostThemeMode).toBe('light');
    expect(setHostThemeMode('')).toBe(false);
  });
});

describe('UiSettingsProvider - pinnedSidebarApps', () => {
  const flush = () => act(async () => { await Promise.resolve(); });
  // nexus-service has no PinnedSidebarApps field on UiSettings/UiSettingsPatch
  // (ProfileRoutes.cs never reads or writes it), so every real GET /preferences
  // response omits ui.pinnedSidebarApps. Mirrored here rather than including
  // the field, so these tests fail the moment that assumption stops holding.
  const serverPrefs = () => ({
    theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' },
    ui: {},
  });

  it('pins an app by appending it to the tail and posts the full array', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    // 'clock' is Page-capable (isPinnableAppKey true) but left out of
    // DEFAULT_PINNED_TAIL, so it is a realistic target for a fresh pin.
    const tail = captured.ctx!.settings.pinnedSidebarApps;
    await act(async () => { captured.ctx!.update({ pinnedSidebarApps: [...tail, 'clock'] }); });

    expect(captured.ctx!.settings.pinnedSidebarApps).toEqual([...tail, 'clock']);
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });
    expect(h.savePreferences).toHaveBeenCalledWith({ ui: { pinnedSidebarApps: [...tail, 'clock'] } }, undefined);
  });

  it('unpins an app by removing it from the tail', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    const tail = captured.ctx!.settings.pinnedSidebarApps;
    const next = tail.filter(k => k !== 'lighting');
    await act(async () => { captured.ctx!.update({ pinnedSidebarApps: next }); });

    expect(captured.ctx!.settings.pinnedSidebarApps).toEqual(next);
    expect(captured.ctx!.settings.pinnedSidebarApps).not.toContain('lighting');
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });
    expect(h.savePreferences).toHaveBeenCalledWith({ ui: { pinnedSidebarApps: next } }, undefined);
  });

  it('reorders the tail and persists the new order', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    const reordered = ['cooling', 'monitoring', 'lighting'];
    await act(async () => { captured.ctx!.update({ pinnedSidebarApps: reordered }); });
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });

    expect(captured.ctx!.settings.pinnedSidebarApps).toEqual(reordered);
    expect(h.savePreferences).toHaveBeenCalledWith({ ui: { pinnedSidebarApps: reordered } }, undefined);
  });

  it('falls back to DEFAULT_PINNED_TAIL for a fresh profile (no local cache, no server value)', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    expect(captured.ctx!.settings.pinnedSidebarApps).toEqual(['monitoring', 'lighting', 'cooling', 'diagnostics']);
  });

  // Boot-order race: nothing in reload() may reset pinnedSidebarApps to
  // DEFAULT_PINNED_TAIL just because the server's ui block omits the field -
  // that fallback-to-base branch in applyServerToLocal is the only thing
  // standing between a user's customization and getting clobbered on every
  // hydrate (mount, profile switch, prefs-topic echo), since the service
  // never echoes this field back at all.
  it('does not clobber a locally held pin+reorder when the server prefs omit the field', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    const customTail = ['cooling', 'devices', 'lighting'];
    await act(async () => { captured.ctx!.update({ pinnedSidebarApps: customTail }); });
    expect(captured.ctx!.settings.pinnedSidebarApps).toEqual(customTail);
    // Let the debounced write settle so no timer leaks into the next test.
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });

    // A later hydrate (profile switch, prefs-topic echo) re-fetches while the
    // server still has no opinion on pinnedSidebarApps.
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    await act(async () => { captured.ctx!.reload(); });
    await flush();

    expect(captured.ctx!.settings.pinnedSidebarApps).toEqual(customTail);
  });

  // The debounced server write is the ONLY channel that could ever make this
  // durable once nexus-service adds the field - so it must not be silently
  // discarded around a shutdown. Guards the fix in scheduleServerWrite/the
  // unmount cleanup: cancelling the timer alone used to drop this write.
  it('flushes a pending pinnedSidebarApps write instead of dropping it on unmount', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    const view = render(
      <UiSettingsProvider serviceOnline manageDom>
        <Consumer />
      </UiSettingsProvider>,
    );
    await flush();

    const customTail = ['lighting', 'cooling', 'monitoring'];
    await act(async () => { captured.ctx!.update({ pinnedSidebarApps: customTail }); });
    // Unmount immediately - well inside the 250ms debounce window - the way
    // an app-close tears the React tree down mid-debounce.
    expect(h.savePreferences).not.toHaveBeenCalled();
    view.unmount();

    expect(h.savePreferences).toHaveBeenCalledWith({ ui: { pinnedSidebarApps: customTail } }, undefined);
  });
});

describe('UiSettingsProvider - debounced write merge', () => {
  const flush = () => act(async () => { await Promise.resolve(); });

  // Regression: switching accent back to 'system' flipped the button to
  // 'custom'. Selecting 'system' writes accentSource, then SystemAccentSync
  // re-asserts accentColor in the same debounce window. scheduleServerWrite
  // used to replace the pending patch, so only accentColor reached the server;
  // accentSource stayed 'custom' there and its 'prefs' echo reverted the UI.
  // Both fields must be merged into one POST.
  it('merges two update() calls in the debounce window into a single write', async () => {
    h.fetchPreferences.mockResolvedValue(prefs('dark'));
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    await act(async () => { captured.ctx!.update({ accentSource: 'system' }); });
    await act(async () => { captured.ctx!.update({ accentColor: '#0078d4' }); });
    // Let the debounce flush.
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });

    expect(h.savePreferences).toHaveBeenCalledTimes(1);
    expect(h.savePreferences).toHaveBeenCalledWith({
      theme: { accentSource: 'system', accentColor: '#0078d4' },
    }, undefined);
  });

  // A nested diagnostics sub-block written across two calls must not lose the
  // first sub-object - the merge recurses one level past the domain block.
  it('deep-merges nested domain sub-blocks written across two calls', async () => {
    h.fetchPreferences.mockResolvedValue(prefs('dark'));
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    await act(async () => { captured.ctx!.update({ diagnosticsNotificationsEnabled: false }); });
    await act(async () => { captured.ctx!.update({ diagnosticsNotificationCooldownMinutes: 120 }); });
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });

    expect(h.savePreferences).toHaveBeenCalledTimes(1);
    expect(h.savePreferences).toHaveBeenCalledWith({
      diagnostics: { notifications: { enabled: false, cooldownMinutes: 120 } },
    }, undefined);
  });
});

describe('UiSettingsProvider - per-page dashboard modes', () => {
  const flush = () => act(async () => { await Promise.resolve(); });
  const serverPrefs = (ui: Record<string, unknown> = {}) => ({
    theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' },
    ui,
  });

  it('defaults both pages to simple and posts a flip for only the touched page', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    expect(captured.ctx!.settings.lightingDashboardMode).toBe('simple');
    expect(captured.ctx!.settings.coolingDashboardMode).toBe('simple');

    await act(async () => { captured.ctx!.update({ lightingDashboardMode: 'advanced' }); });
    expect(captured.ctx!.settings.lightingDashboardMode).toBe('advanced');
    // The other page's mode is untouched by the flip.
    expect(captured.ctx!.settings.coolingDashboardMode).toBe('simple');
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });
    expect(h.savePreferences).toHaveBeenCalledWith({ ui: { lightingDashboardMode: 'advanced' } }, undefined);
  });

  it('hydrates each page from the server and ignores an unknown value', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs({ lightingDashboardMode: 'advanced', coolingDashboardMode: 'simple' }));
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();
    expect(captured.ctx!.settings.lightingDashboardMode).toBe('advanced');
    expect(captured.ctx!.settings.coolingDashboardMode).toBe('simple');

    // An unknown wire value (future schema, corruption) keeps the local value.
    h.fetchPreferences.mockResolvedValue(serverPrefs({ lightingDashboardMode: 'bogus' }));
    await act(async () => { h.prefsCb?.(); });
    await flush();
    expect(captured.ctx!.settings.lightingDashboardMode).toBe('advanced');
  });
});

describe('UiSettingsProvider - sidebar collapse', () => {
  const flush = () => act(async () => { await Promise.resolve(); });
  const serverPrefs = (ui: Record<string, unknown> = {}) => ({
    theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' },
    ui,
  });

  it('hydrates from the server and posts a toggle under ui.sidebarCollapsed', async () => {
    vi.useFakeTimers();
    h.fetchPreferences.mockResolvedValue(serverPrefs({ sidebarCollapsed: true }));
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();
    expect(captured.ctx!.settings.sidebarCollapsed).toBe(true);

    await act(async () => { captured.ctx!.update({ sidebarCollapsed: false }); });
    expect(captured.ctx!.settings.sidebarCollapsed).toBe(false);
    await act(async () => { vi.runOnlyPendingTimers(); });
    expect(h.savePreferences).toHaveBeenCalledWith({ ui: { sidebarCollapsed: false } }, undefined);
  });

  it('keeps a toggle until its write lands when an older fetch resolves with the old value', async () => {
    vi.useFakeTimers();
    let resolveFetch!: (v: unknown) => void;
    let resolveSave!: (v: unknown) => void;
    h.fetchPreferences.mockReturnValue(new Promise(r => { resolveFetch = r; }));
    h.savePreferences.mockReturnValue(new Promise(r => { resolveSave = r; }));
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });

    await act(async () => { captured.ctx!.update({ sidebarCollapsed: true }); });
    // Past the debounce: the POST is in flight when the stale fetch answers.
    await act(async () => { vi.runOnlyPendingTimers(); });
    expect(h.savePreferences).toHaveBeenCalledWith({ ui: { sidebarCollapsed: true } }, undefined);
    await act(async () => { resolveFetch(serverPrefs({ sidebarCollapsed: false })); });
    await flush();
    expect(captured.ctx!.settings.sidebarCollapsed).toBe(true);

    // Once the write has landed, the server is authoritative again.
    await act(async () => { resolveSave(undefined); });
    await flush();
    h.fetchPreferences.mockResolvedValue(serverPrefs({ sidebarCollapsed: false }));
    await act(async () => { captured.ctx!.reload(); });
    await flush();
    expect(captured.ctx!.settings.sidebarCollapsed).toBe(false);
  });
});

describe('UiSettingsProvider - features patch', () => {
  const flush = () => act(async () => { await Promise.resolve(); });
  const serverPrefs = () => ({
    theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' },
    features: { lighting: true, cooling: true, monitoring: true, diagnostics: true },
  });

  it('patches only the toggled feature, leaving the other three local flags and the wire patch untouched', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    await act(async () => { captured.ctx!.update({ featureCoolingEnabled: false }); });
    expect(captured.ctx!.settings.featureCoolingEnabled).toBe(false);
    expect(captured.ctx!.settings.featureLightingEnabled).toBe(true);
    expect(captured.ctx!.settings.featureMonitoringEnabled).toBe(true);
    expect(captured.ctx!.settings.featureDiagnosticsEnabled).toBe(true);
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });
    expect(h.savePreferences).toHaveBeenCalledWith({ features: { cooling: false } }, undefined);
  });

  it('a prefs-topic echo after the write does not clobber the other three flags', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    await act(async () => { captured.ctx!.update({ featureCoolingEnabled: false }); });
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });

    h.fetchPreferences.mockResolvedValue({
      theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' },
      features: { lighting: true, cooling: false, monitoring: true, diagnostics: true },
    });
    await act(async () => { h.prefsCb?.(); });
    await flush();

    expect(captured.ctx!.settings.featureLightingEnabled).toBe(true);
    expect(captured.ctx!.settings.featureCoolingEnabled).toBe(false);
    expect(captured.ctx!.settings.featureMonitoringEnabled).toBe(true);
    expect(captured.ctx!.settings.featureDiagnosticsEnabled).toBe(true);
  });
});

describe('notifyConflictLaunches', () => {
  const flush = () => act(async () => { await Promise.resolve(); });

  it('a server that omits the field maps to true', async () => {
    h.fetchPreferences.mockResolvedValue(prefs('dark'));
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    expect(captured.ctx!.settings.notifyConflictLaunches).toBe(true);
  });

  it('hydrates false from the server and posts a change under ui', async () => {
    h.fetchPreferences.mockResolvedValue({
      ...prefs('dark'),
      ui: { notifyConflictLaunches: false },
    });
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    expect(captured.ctx!.settings.notifyConflictLaunches).toBe(false);

    await act(async () => { captured.ctx!.update({ notifyConflictLaunches: true }); });
    await act(async () => { await new Promise(r => setTimeout(r, 300)); });
    expect(h.savePreferences).toHaveBeenCalledWith({ ui: { notifyConflictLaunches: true } }, undefined);
  });
});

describe('endConflictsOnLaunch', () => {
  const flush = () => act(async () => { await Promise.resolve(); });

  it('a server that omits the field maps to false', async () => {
    h.fetchPreferences.mockResolvedValue(prefs('dark'));
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    expect(captured.ctx!.settings.endConflictsOnLaunch).toBe(false);
  });

  it('hydrates true from the server and posts a change under ui', async () => {
    h.fetchPreferences.mockResolvedValue({
      ...prefs('dark'),
      ui: { endConflictsOnLaunch: true },
    });
    h.savePreferences.mockResolvedValue(undefined);
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();

    expect(captured.ctx!.settings.endConflictsOnLaunch).toBe(true);

    await act(async () => { captured.ctx!.update({ endConflictsOnLaunch: false }); });
    await waitFor(() => expect(h.savePreferences).toHaveBeenCalledWith({ ui: { endConflictsOnLaunch: false } }, undefined));
  });
});

describe('UiSettingsProvider - readRamTemperatures', () => {
  const flush = () => act(async () => { await Promise.resolve(); });
  const mount = async () => {
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();
  };
  const base = { theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' }, ui: {} };

  it('is off when the server omits the field', async () => {
    h.fetchPreferences.mockResolvedValue(base);
    await mount();
    expect(captured.ctx!.settings.readRamTemperatures).toBe(false);
  });

  it('hydrates true from the root preferences field', async () => {
    h.fetchPreferences.mockResolvedValue({ ...base, readRamTemperatures: true });
    await mount();
    expect(captured.ctx!.settings.readRamTemperatures).toBe(true);
  });

  it('hydrates false from the root preferences field', async () => {
    h.fetchPreferences.mockResolvedValue({ ...base, readRamTemperatures: false });
    await mount();
    expect(captured.ctx!.settings.readRamTemperatures).toBe(false);
  });

  it('posts the change as a root field, not under monitoring', async () => {
    h.fetchPreferences.mockResolvedValue(base);
    h.savePreferences.mockResolvedValue(undefined);
    await mount();
    vi.useFakeTimers();
    await act(async () => { captured.ctx!.update({ readRamTemperatures: true }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(h.savePreferences).toHaveBeenCalledTimes(1);
    expect(h.savePreferences).toHaveBeenCalledWith({ readRamTemperatures: true }, undefined);
  });
});

describe('UiSettingsProvider - powerMonitorsEnabled', () => {
  const flush = () => act(async () => { await Promise.resolve(); });
  const base = { theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' }, ui: {} };
  const mount = async () => {
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();
  };

  it('defaults to true when the service omits the field', async () => {
    h.fetchPreferences.mockResolvedValue(base);
    await mount();
    expect(captured.ctx!.settings.powerMonitorsEnabled).toBe(true);
  });

  it('hydrates false from the root preferences field', async () => {
    h.fetchPreferences.mockResolvedValue({ ...base, powerMonitorsEnabled: false });
    await mount();
    expect(captured.ctx!.settings.powerMonitorsEnabled).toBe(false);
  });

  it('posts the change as a root field', async () => {
    h.fetchPreferences.mockResolvedValue(base);
    h.savePreferences.mockResolvedValue(undefined);
    await mount();
    vi.useFakeTimers();
    await act(async () => { captured.ctx!.update({ powerMonitorsEnabled: false }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(h.savePreferences).toHaveBeenCalledTimes(1);
    expect(h.savePreferences).toHaveBeenCalledWith({ powerMonitorsEnabled: false }, undefined);
  });
});

describe('UiSettingsProvider - amdGpuLighting', () => {
  const flush = () => act(async () => { await Promise.resolve(); });
  const mount = async () => {
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await flush();
  };
  const base = { theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' }, ui: {} };

  it('is off and not applicable when the server omits the fields', async () => {
    h.fetchPreferences.mockResolvedValue(base);
    await mount();
    expect(captured.ctx!.settings.amdGpuLighting).toBe(false);
    expect(captured.ctx!.settings.amdGpuLightingApplicable).toBe(false);
  });

  it('hydrates both fields from the root preferences', async () => {
    h.fetchPreferences.mockResolvedValue({ ...base, amdGpuLighting: true, amdGpuLightingApplicable: true });
    await mount();
    expect(captured.ctx!.settings.amdGpuLighting).toBe(true);
    expect(captured.ctx!.settings.amdGpuLightingApplicable).toBe(true);
  });

  it('posts the change as a root field', async () => {
    h.fetchPreferences.mockResolvedValue(base);
    h.savePreferences.mockResolvedValue(undefined);
    await mount();
    vi.useFakeTimers();
    await act(async () => { captured.ctx!.update({ amdGpuLighting: true }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(h.savePreferences).toHaveBeenCalledTimes(1);
    expect(h.savePreferences).toHaveBeenCalledWith({ amdGpuLighting: true }, undefined);
  });
});

describe('theme section writes', () => {
  const emptyTheme = { theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' }, ui: {} };
  const mountWithStored = async (general: Record<string, unknown>) => {
    localStorage.setItem('nexus_settings', JSON.stringify({ general }));
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await waitFor(() => expect(captured.ctx!.hydrated).toBe(true));
  };
  // Longer than the write debounce, so a boot write would have fired.
  const settle = () => act(async () => { await new Promise(r => setTimeout(r, 400)); });

  it('does not write the theme on boot when the stored window values equal the defaults', async () => {
    h.fetchPreferences.mockResolvedValue(emptyTheme);
    h.savePreferences.mockResolvedValue(undefined);
    await mountWithStored({ backgroundMode: 'glass', accentSource: 'system' });
    await settle();
    expect(h.savePreferences).not.toHaveBeenCalled();
  });

  it('still migrates a stored non-default value the server never held', async () => {
    h.fetchPreferences.mockResolvedValue(emptyTheme);
    h.savePreferences.mockResolvedValue(undefined);
    await mountWithStored({ backgroundMode: 'flat', accentSource: 'system' });
    await settle();
    expect(h.savePreferences).toHaveBeenCalledTimes(1);
    expect(h.savePreferences).toHaveBeenCalledWith({ theme: { backgroundMode: 'flat' } }, undefined);
  });

  it('saves the theme when the user changes it', async () => {
    h.fetchPreferences.mockResolvedValue(emptyTheme);
    h.savePreferences.mockResolvedValue(undefined);
    await mountWithStored({ backgroundMode: 'glass', accentSource: 'system' });
    await settle();
    expect(h.savePreferences).not.toHaveBeenCalled();
    await act(async () => { captured.ctx!.update({ themeMode: 'light' }); });
    await settle();
    expect(h.savePreferences).toHaveBeenCalledTimes(1);
    expect(h.savePreferences).toHaveBeenCalledWith({ theme: { themeMode: 'light' } }, undefined);
  });
});

describe('accentSourceKnown', () => {
  const custom = { theme: { themeMode: 'dark', accentColor: '#112233', language: 'en' }, ui: {} };
  const mount = async () => {
    await act(async () => {
      render(
        <UiSettingsProvider serviceOnline manageDom>
          <Consumer />
        </UiSettingsProvider>,
      );
    });
    await waitFor(() => expect(captured.ctx!.hydrated).toBe(true));
  };

  it('stays unknown for a defaults-only window against a server with no source and a custom accent', async () => {
    h.fetchPreferences.mockResolvedValue(custom);
    await mount();
    expect(captured.ctx!.accentSourceKnown).toBe(false);
  });

  it('stays unknown after a reload, when the window has persisted its own defaults', async () => {
    h.fetchPreferences.mockResolvedValue(custom);
    const first = render(<UiSettingsProvider serviceOnline manageDom><Consumer /></UiSettingsProvider>);
    await waitFor(() => expect(captured.ctx!.hydrated).toBe(true));
    first.unmount();
    expect(localStorage.getItem('nexus_settings')).not.toBeNull();
    captured.ctx = null;
    await mount();
    expect(captured.ctx!.accentSourceKnown).toBe(false);
  });

  it('is known when the server stores a source', async () => {
    h.fetchPreferences.mockResolvedValue({ theme: { ...custom.theme, accentSource: 'custom' }, ui: {} });
    await mount();
    expect(captured.ctx!.accentSourceKnown).toBe(true);
  });

  it('is known for a window that carried saved settings', async () => {
    localStorage.setItem('nexus_settings', JSON.stringify({ general: { accentSource: 'system' } }));
    h.fetchPreferences.mockResolvedValue(custom);
    await mount();
    expect(captured.ctx!.accentSourceKnown).toBe(true);
  });

  it('is known for a defaults-only window when the server accent is still the default', async () => {
    h.fetchPreferences.mockResolvedValue({ theme: { ...custom.theme, accentColor: getDefaultSettings().general.accentColor }, ui: {} });
    await mount();
    expect(captured.ctx!.accentSourceKnown).toBe(true);
  });

  it('stays known after a reload once the default accent has been replaced (fresh install sync)', async () => {
    h.fetchPreferences.mockResolvedValue({ theme: { ...custom.theme, accentColor: getDefaultSettings().general.accentColor }, ui: {} });
    const first = render(<UiSettingsProvider serviceOnline manageDom><Consumer /></UiSettingsProvider>);
    await waitFor(() => expect(captured.ctx!.accentSourceKnown).toBe(true));
    first.unmount();
    h.fetchPreferences.mockResolvedValue(custom);
    await mount();
    expect(captured.ctx!.accentSourceKnown).toBe(true);
  });

  it('isAccentSourceKnown needs a server source, saved settings or a default accent', () => {
    expect(isAccentSourceKnown(undefined, false, '#2563eb')).toBe(false);
    expect(isAccentSourceKnown({ accentSource: '', accentColor: '#112233' }, false, '#2563eb')).toBe(false);
    expect(isAccentSourceKnown({ accentSource: 'system' }, false, '#2563eb')).toBe(true);
    expect(isAccentSourceKnown({ accentColor: '#112233' }, true, '#2563eb')).toBe(true);
    expect(isAccentSourceKnown({ accentColor: '#2563eb' }, false, '#2563eb')).toBe(true);
  });
});
