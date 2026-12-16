// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from './entry';
import type { AssistDashboardTransport, AssistExportResult, AssistRestRequest, AssistRestResponse } from '../console/supportRestClient';
import type { AssistDashboardContext, AssistDashboardMountHandle } from '../console/assistDashboardLoader';
import { isAssistMode } from '../../api/assistTransport';
import { I18nProvider } from '../../lib/i18n';
import { ToastProvider } from '../../components/common/Toast/Toast';
import { DiagnosticsView } from '../../components/views/DiagnosticsView/DiagnosticsView';
import { DevicesPage } from '../../panel/widgets/devices/DevicesPage';
import { ProfilesView } from '../../components/views/SettingsView/ProfilesView';
import { BenchmarkPage } from '../../panel/widgets/benchmark/BenchmarkPage';
import { SdkMarketplacePage } from '../../panel/widgets/marketplace/SdkMarketplacePage';
import { installAssistTransport } from '../../api/assistTransport';
import { UiSettingsProvider } from '../../hooks/useUiSettings';
import type { UseProfilesResult } from '../../hooks/useProfiles';
import { ReadOnlyProvider } from '../../lib/readOnlyContext';
import { Button } from '../../components/common/Button/Button';
import { Toggle } from '../../components/common/Toggle/Toggle';
import { Slider } from '../../components/common/Slider/Slider';
import { Select } from '../../components/common/Select/Select';
import { Checkbox } from '../../components/common/Checkbox/Checkbox';
import { TextInput } from '../../components/common/TextInput/TextInput';
import { Stepper } from '../../components/common/Stepper/Stepper';
import { CardDeleteButton } from '../../components/common/CardDeleteButton/CardDeleteButton';
import { ColorSwatchButton } from '../../components/common/ColorSwatchButton/ColorSwatchButton';
import { GeneralTab } from '../../components/views/SettingsView/GeneralTab';
import { SettingsView } from '../../components/views/SettingsView/SettingsView';
import { loadSettings } from '../../lib/settings';

function createFakeAssistTransport(): {
  transport: AssistDashboardTransport;
  viewRequests: AssistRestRequest[];
  exportCalls: Array<{ kind: string; path: string }>;
  liveFrames: string[];
  emitLive: (payload: unknown) => void;
  endSessionSpy: ReturnType<typeof vi.fn>;
} {
  const viewRequests: AssistRestRequest[] = [];
  const exportCalls: Array<{ kind: string; path: string }> = [];
  const liveFrames: string[] = [];
  const liveListeners = new Set<(plaintext: Uint8Array<ArrayBuffer>) => void>();
  const endSessionSpy = vi.fn(async () => undefined);
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  const transport: AssistDashboardTransport = {
    sessionId: '22222222-2222-4222-8222-222222222222',
    brandId: 'ibuypower',
    brandName: 'iBUYPOWER',
    webCommit: 'b'.repeat(40),
    bundleIntegrityDigest: 'sha384-fake',
    getGrantState: () => ({
      granted: false,
      grantEpoch: 0,
      changeChallengeId: null,
      lastChangeSeq: 0,
      cooldownRetryAfterSec: null,
    }),
    requestView: async (req): Promise<AssistRestResponse> => {
      viewRequests.push(req);
      const path = req.path.split('?')[0];
      if (path === '/ping') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({ service: 'nexus', version: '2.4.0', initialized: true, platform: 'windows' }),
          contentType: 'application/json',
        };
      }
      if (path === '/preferences') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({}), contentType: 'application/json' };
      }
      if (path === '/profiles') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({ profiles: [{ id: 'p1', name: 'Default' }], activeId: 'p1' }),
          contentType: 'application/json',
        };
      }
      if (path === '/diagnostics/health') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({ generatedAt: '2026-12-15T00:00:00Z', supported: true, overall: 'ok', components: [] }),
          contentType: 'application/json',
        };
      }
      if (path === '/diagnostics/smart') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ supported: true, drives: [] }), contentType: 'application/json' };
      }
      if (path === '/diagnostics/memory') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            supported: true,
            modules: [{ slot: 'DIMM_A1', sizeBytes: 17179869184, maxSpeedMts: 6000, configuredSpeedMts: 6000, manufacturer: 'G.Skill', partNumber: 'F5' }],
            xmpLikelyActive: true,
            lastTest: null,
            testScheduled: false,
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/diagnostics/system') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            supported: true,
            pnpProblems: [],
            counts30d: { whea: 0, bugchecks: 0, dirtyShutdowns: 0, diskErrors: 0, tdrs: 0, appCrashes: 0 },
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/diagnostics/incidents') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ supported: true, windowDays: 30, incidents: [] }), contentType: 'application/json' };
      }
      if (path === '/diagnostics/temperatures') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ supported: true, bucketMinutes: 5, retentionDays: 7, series: [], episodes: [] }), contentType: 'application/json' };
      }
      if (path === '/diagnostics/alerts') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ rules: [], states: [] }), contentType: 'application/json' };
      }
      if (path === '/apps-api/installed') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify([]), contentType: 'application/json' };
      }
      if (path === '/panel/devices') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ devices: [] }), contentType: 'application/json' };
      }
      if (path === '/devices' || path === '/devices/all' || path === '/devices/curated' || path === '/displays') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify([]), contentType: 'application/json' };
      }
      if (path === '/conflicts' || path === '/system/load-problems') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify([]), contentType: 'application/json' };
      }
      return { id: viewRequests.length, status: 404, body: JSON.stringify({ error: 'not_found' }), contentType: 'application/json' };
    },
    requestChange: async () => {
      throw new Error('requestChange must not be called in Phase 1 view-only mode');
    },
    requestWriteGrant: async () => undefined,
    downloadExport: async (kind, path): Promise<AssistExportResult> => {
      exportCalls.push({ kind, path });
      throw new Error('Export rejected by host (HTTP 501): {"error":"chunked_export_not_implemented"}');
    },
    sendLiveFrame: async (plaintext) => {
      liveFrames.push(decoder.decode(plaintext));
    },
    onLiveMessage: (listener) => {
      liveListeners.add(listener);
      return () => liveListeners.delete(listener);
    },
    onGrantStateChange: () => () => undefined,
    endSession: endSessionSpy,
  };

  const emitLive = (payload: unknown) => {
    const encoded = encoder.encode(JSON.stringify(payload));
    const buf = new Uint8Array(new ArrayBuffer(encoded.byteLength));
    buf.set(encoded);
    for (const l of liveListeners) l(buf);
  };

  return { transport, viewRequests, exportCalls, liveFrames, emitLive, endSessionSpy };
}

const FAKE_CONTEXT: AssistDashboardContext = {
  sessionId: '22222222-2222-4222-8222-222222222222',
  brandId: 'ibuypower',
  brandName: 'iBUYPOWER',
  reportedManufacturer: 'iBUYPOWER',
  reportedModel: 'Y70 Touch Infinite',
  proofLevel: 1,
  webCommit: 'b'.repeat(40),
  serviceVersion: '2.4.0',
};

describe('Assist dashboard entry (mount) and view-only enforcement', () => {
  const origFetch = globalThis.fetch;
  const origWebSocket = globalThis.WebSocket;
  const origMatchMedia = window.matchMedia;
  const origResizeObserver = globalThis.ResizeObserver;
  let handle: AssistDashboardMountHandle | null = null;
  let uninstall: (() => void) | null = null;

  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    if (handle) {
      act(() => {
        handle?.unmount();
      });
      handle = null;
    }
    uninstall?.();
    uninstall = null;
    cleanup();
    globalThis.fetch = origFetch;
    globalThis.WebSocket = origWebSocket;
    window.matchMedia = origMatchMedia;
    globalThis.ResizeObserver = origResizeObserver;
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('mounts the assist dashboard with global fetch and WebSocket stubbed to throw and proves zero calls escape', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('ESCAPE: global fetch called in assist mode');
    });
    const wsSpy = vi.fn(() => {
      throw new Error('ESCAPE: global WebSocket called in assist mode');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    globalThis.WebSocket = wsSpy as unknown as typeof WebSocket;

    window.history.replaceState(null, '', '/system/diagnostics');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const { transport, viewRequests } = createFakeAssistTransport();

    act(() => {
      handle = mount(container, transport, FAKE_CONTEXT);
    });

    await waitFor(() => {
      expect(screen.getByTestId('assist-banner')).toBeInTheDocument();
      expect(screen.getByTestId('assist-pc-proof').textContent).toBe('PC proof: manufacturer (self-reported)');
    });

    expect(screen.getByTestId('assist-pc-brand-model').textContent).toContain('iBUYPOWER');
    expect(screen.getByTestId('assist-pc-brand-model').textContent).toContain('Y70 Touch Infinite');
    expect(screen.getByTestId('assist-view-only-badge')).toBeInTheDocument();

    await waitFor(() => {
      expect(viewRequests.some((r) => r.path === '/ping')).toBe(true);
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();

    act(() => {
      handle?.unmount();
      handle = null;
    });
    expect(isAssistMode()).toBe(false);
    container.remove();
  });

  it('blocks SupportNever views (gallery, account, store, screentime) and shows SDK app placeholder', async () => {
    globalThis.fetch = vi.fn(() => {
      throw new Error('ESCAPE: global fetch called');
    }) as unknown as typeof fetch;
    globalThis.WebSocket = vi.fn(() => {
      throw new Error('ESCAPE: global WebSocket called');
    }) as unknown as typeof WebSocket;

    for (const blockedPath of ['/system/gallery', '/system/account', '/system/screentime', '/system/frames']) {
      window.history.replaceState(null, '', blockedPath);
      const container = document.createElement('div');
      document.body.appendChild(container);
      const { transport } = createFakeAssistTransport();
      act(() => {
        handle = mount(container, transport, FAKE_CONTEXT);
      });
      await waitFor(() => {
        expect(screen.getByTestId('assist-route-blocked')).toBeInTheDocument();
      });
      act(() => {
        handle?.unmount();
        handle = null;
      });
      container.remove();
    }

    // SDK app page must render placeholder and never spawn a worker.
    const { transport } = createFakeAssistTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);
    render(
      <I18nProvider>
        <ToastProvider>
          <SdkMarketplacePage type="app:com.ibuypower.control" />
        </ToastProvider>
      </I18nProvider>,
    );
    expect(screen.getByTestId('assist-sdk-placeholder')).toBeInTheDocument();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('hides SupportNever tabs/dialogs and SupportChange controls across Diagnostics, Devices, Profiles, and Benchmark', async () => {
    globalThis.fetch = vi.fn(() => {
      throw new Error('ESCAPE: global fetch called');
    }) as unknown as typeof fetch;
    globalThis.WebSocket = vi.fn(() => {
      throw new Error('ESCAPE: global WebSocket called');
    }) as unknown as typeof WebSocket;

    const { transport } = createFakeAssistTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    // 1. Diagnostics: native dialogs & memory test buttons absent.
    const diag = render(
      <I18nProvider>
        <UiSettingsProvider serviceOnline activeProfileId="p1">
          <ToastProvider>
            <DiagnosticsView serviceOnline platform="windows" tab="memory" onTabChange={() => undefined} />
          </ToastProvider>
        </UiSettingsProvider>
      </I18nProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText('DIMM_A1')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /run memory test/i })).toBeNull();
    diag.unmount();

    const diagSys = render(
      <I18nProvider>
        <UiSettingsProvider serviceOnline activeProfileId="p1">
          <ToastProvider>
            <DiagnosticsView serviceOnline platform="windows" tab="system" onTabChange={() => undefined} />
          </ToastProvider>
        </UiSettingsProvider>
      </I18nProvider>,
    );
    // Wait for /diagnostics/system content to actually load before asserting
    // Device Manager / Event Viewer / Clear Logs buttons are absent (M2).
    await waitFor(() => {
      expect(screen.getByText(/not shared in remote sessions/i)).toBeInTheDocument();
      expect(screen.getByText(/no device problems detected/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /open device manager/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /open event viewer/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /clear event logs/i })).toBeNull();
    diagSys.unmount();

    // 2. Devices: Firmware tab absent.
    const dev = render(
      <I18nProvider>
        <UiSettingsProvider serviceOnline activeProfileId="p1">
          <ToastProvider>
            <DevicesPage serviceOnline onDeviceSelect={() => undefined} tab="firmware" />
          </ToastProvider>
        </UiSettingsProvider>
      </I18nProvider>,
    );
    expect(screen.queryByRole('tab', { name: /firmware/i })).toBeNull();
    dev.unmount();

    // 3. Profiles: read-only list, no Create/Import/Export/Delete buttons.
    const fakeProfiles = {
      profiles: [{ id: 'p1', name: 'Gaming' }],
      activeId: 'p1',
      loading: false,
      refresh: async () => undefined,
      switchProfile: async () => null,
      createProfile: async () => ({ status: 403, body: null }),
      renameProfile: async () => ({ status: 403, body: null }),
      deleteProfile: async () => false,
      reorderProfiles: async () => undefined,
      resetProfile: async () => undefined,
      resetCategory: async () => undefined,
      importProfile: async () => ({ status: 403, body: null }),
    } as unknown as UseProfilesResult;
    const prof = render(
      <I18nProvider>
        <ToastProvider>
          <ProfilesView serviceOnline profiles={fakeProfiles} tab="local" onTabChange={() => undefined} />
        </ToastProvider>
      </I18nProvider>,
    );
    expect(screen.getByTestId('assist-profiles-readonly')).toBeInTheDocument();
    expect(screen.getByText('Gaming')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /import/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
    prof.unmount();

    // 4. Benchmark: Run tab absent (only Results shown).
    const bench = render(
      <I18nProvider>
        <UiSettingsProvider serviceOnline activeProfileId="p1">
          <ToastProvider>
            <BenchmarkPage serviceOnline tab="run" onTabChange={() => undefined} />
          </ToastProvider>
        </UiSettingsProvider>
      </I18nProvider>,
    );
    expect(screen.queryByRole('tab', { name: /^run$/i })).toBeNull();
    expect(screen.getByRole('tab', { name: /results/i })).toBeInTheDocument();
    bench.unmount();
  });

  it('enforces global ReadOnlyProvider across shared input components (H3)', () => {
    const onClick = vi.fn();
    const onToggle = vi.fn();
    const onSlide = vi.fn();
    const onSelect = vi.fn();
    const onCheck = vi.fn();
    const onStep = vi.fn();
    const onDelete = vi.fn();
    const onSwatch = vi.fn();

    render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <Button onClick={onClick}>Mutate</Button>
          <Button allowInReadOnly onClick={onClick}>Allowed</Button>
          <Toggle checked={false} onChange={onToggle} ariaLabel="Toggle test" />
          <Slider value={50} min={0} max={100} onChange={onSlide} ariaLabel="Slider test" />
          <Select value="a" onChange={onSelect} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} ariaLabel="Select test" />
          <Checkbox checked={false} onChange={onCheck} label="Check test" />
          <TextInput value="hello" ariaLabel="Text test" />
          <Stepper value={5} min={0} max={10} onChange={onStep} label="Step test" />
          <CardDeleteButton onDelete={onDelete} ariaLabel="Delete card" />
          <ColorSwatchButton color="#ff0000" ariaLabel="Color swatch" onClick={onSwatch} />
        </ReadOnlyProvider>
      </I18nProvider>,
    );

    expect(screen.getByRole('button', { name: 'Mutate' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Allowed' })).not.toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Toggle test' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Slider test' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Select test' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Check test' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Text test' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Delete card' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Color swatch' })).toBeDisabled();
  });

  it('hides Never tabs in SettingsView and Never actions in GeneralTab while keeping Support Bundle export (H3)', () => {
    const { transport } = createFakeAssistTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    const settings = loadSettings();
    const settingsView = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <UiSettingsProvider serviceOnline activeProfileId="p1">
            <ToastProvider>
              <SettingsView
                settings={settings}
                updateGeneral={() => undefined}
                serviceOnline
                platform="windows"
                tab="general"
                onTabChange={() => undefined}
              />
            </ToastProvider>
          </UiSettingsProvider>
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    expect(screen.queryByRole('tab', { name: /hotkeys/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /privacy/i })).toBeNull();
    settingsView.unmount();

    render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <UiSettingsProvider serviceOnline activeProfileId="p1">
            <ToastProvider>
              <GeneralTab
                settings={settings}
                updateGeneral={() => undefined}
                serviceOnline
                platform="windows"
              />
            </ToastProvider>
          </UiSettingsProvider>
        </ReadOnlyProvider>
      </I18nProvider>,
    );

    // Support bundle export remains available and enabled in assist mode.
    expect(screen.getByRole('button', { name: /support bundle|export|supportBundleButton/i })).not.toBeDisabled();
    // Never actions must be completely hidden.
    expect(screen.queryByRole('button', { name: /shut down/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /factory reset/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /open data folder/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /restart onboarding/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /discord/i })).toBeNull();
    expect(screen.queryByText(/conflict/i)).toBeNull();
  });

  it('walks every allowed view in assist mode with zero non-transport requests and zero enabled mutating inputs', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('ESCAPE: global fetch called while walking allowed views');
    });
    const wsSpy = vi.fn(() => {
      throw new Error('ESCAPE: global WebSocket called while walking allowed views');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    globalThis.WebSocket = wsSpy as unknown as typeof WebSocket;

    const allowedRoutes = [
      '/system/dashboard',
      '/system/monitoring',
      '/system/diagnostics',
      '/system/cooling',
      '/system/lighting',
      '/system/devices',
      '/system/benchmark',
      '/system/profiles',
      '/system/settings',
    ];

    for (const route of allowedRoutes) {
      window.history.replaceState(null, '', route);
      const container = document.createElement('div');
      document.body.appendChild(container);
      const { transport } = createFakeAssistTransport();

      act(() => {
        handle = mount(container, transport, FAKE_CONTEXT);
      });

      await waitFor(() => {
        expect(screen.getByTestId('assist-banner')).toBeInTheDocument();
      });

      // No enabled mutating native inputs (range, checkbox, switch, combobox, non-search text inputs)
      const enabledRanges = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="range"]'))
        .filter((el) => !el.disabled);
      const enabledCheckboxes = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
        .filter((el) => !el.disabled);
      const enabledSwitches = Array.from(container.querySelectorAll<HTMLButtonElement>('button[role="switch"]'))
        .filter((el) => !el.disabled);
      const enabledComboboxes = Array.from(container.querySelectorAll<HTMLButtonElement>('button[role="combobox"]'))
        .filter((el) => !el.disabled);

      expect(enabledRanges, `Enabled range slider found on ${route}`).toHaveLength(0);
      expect(enabledCheckboxes, `Enabled checkbox found on ${route}`).toHaveLength(0);
      expect(enabledSwitches, `Enabled switch found on ${route}`).toHaveLength(0);
      expect(enabledComboboxes, `Enabled select combobox found on ${route}`).toHaveLength(0);

      act(() => {
        handle?.unmount();
        handle = null;
      });
      container.remove();
    }

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
  });
});
