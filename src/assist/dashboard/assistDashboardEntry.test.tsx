// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { UiSettingsProvider, useUiSettings } from '../../hooks/useUiSettings';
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
import { ChipGroup } from '../../components/common/ChipGroup/ChipGroup';
import { IconLabelButton } from '../../components/common/IconLabelButton/IconLabelButton';
import { HsvPicker } from '../../components/common/HsvPicker/HsvPicker';
import { ColorSlots } from '../../components/common/ColorSlots/ColorSlots';
import { GradientStopsEditor } from '../../components/common/GradientStopsEditor/GradientStopsEditor';
import { EditableText } from '../../components/common/Editable/EditableText';
import { EditableNumber } from '../../components/common/Editable/EditableNumber';
import { SortableList } from '../../components/common/SortableList/SortableList';
import { LedMapEditor } from '../../panel/widgets/lighting/page/LedMapEditor';
import { CurveGraph } from '../../panel/widgets/cooling/page/CurveEditor';
import { DeviceCanvas } from '../../components/common/DeviceCanvas/DeviceCanvas';
import { AboutModal } from '../../components/common/AboutModal/AboutModal';
import { ServiceRequired } from '../../components/views/ServiceRequired';
import { PanelDevicePage } from '../../components/views/DevicePage/PanelDevicePage';
import { KeebDevicePage } from '../../components/views/DevicePage/KeebDevicePage';
import { DashboardTab } from '../../components/views/AppsView/DashboardTab';
import { ManualRgbDevicesSection } from '../../components/views/SettingsView/ManualRgbDevicesSection';
import { MonitoringEventsSettings } from '../../panel/widgets/monitoring/page/MonitoringEventsSettings';
import { LightingCoolingSection } from '../../components/views/SettingsView/LightingCoolingSection';
import { useHistoryShortcut } from '../../hooks/useUndoRedo';
import { GeneralTab } from '../../components/views/SettingsView/GeneralTab';
import { SettingsView } from '../../components/views/SettingsView/SettingsView';
import { loadSettings, saveSettings } from '../../lib/settings';
import { DeckGrid } from '../../panel/widgets/deck/DeckGrid';
import { installAssistInteractionGuard } from './interactionGuard';
import { matchAssistRouteCapability } from '../../api/assistCapabilities';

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
      if (path === '/devices' || path === '/devices/all') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify([
            {
              id: 'tryx',
              name: 'Tryx Panorama',
              category: 'cooler',
              connected: true,
              firmwareVersion: '1.0.0',
              hasPage: true,
              nexusControlEnabled: true,
              supportsNexusControl: true,
            },
          ]),
          contentType: 'application/json',
        };
      }
      if (path === '/devices/curated' || path === '/displays') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify([]), contentType: 'application/json' };
      }
      if (path === '/cooling/fans') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            channels: [
              {
                id: 'fan-1',
                name: 'Front Intake',
                dutyPercent: 55,
                rpm: 1200,
                mode: 'Manual',
                controlled: true,
                classification: 'Controllable',
                deviceId: 'np50:1',
                deviceName: 'HYTE NP50',
              },
              {
                id: 'fan-2',
                name: 'CPU Fan',
                dutyPercent: 45,
                rpm: 1050,
                mode: 'Curve',
                controlled: true,
                classification: 'Controllable',
                deviceId: null,
                deviceName: null,
              },
            ],
            groups: [
              { id: 'grp-1', name: 'Front Intake Group', members: ['fan-1'] },
            ],
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/cooling/curves') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            curves: [
              {
                id: 'c1',
                name: 'Quiet',
                sensorId: 'cpu-temp',
                points: [{ temp: 30, speed: 30 }, { temp: 80, speed: 100 }],
              },
            ],
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/cooling/sources') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            sources: [{ id: 'cpu-temp', name: 'CPU Package', category: 'CPU', value: 48 }],
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/cooling/presets' || path === '/cooling/profiles') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ presets: [], profiles: [] }), contentType: 'application/json' };
      }
      if (path === '/cooling/guard') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({ enabled: false, heal: { undoAvailable: false }, restoreAvailable: false }),
          contentType: 'application/json',
        };
      }
      if (path === '/lighting/status') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({ rgbRunning: true, openRgbConnected: true }),
          contentType: 'application/json',
        };
      }
      if (path === '/lighting/scene') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            objects: [],
            bindings: {},
            view: { enabled: false },
            modelRev: null,
            caseId: 'y70',
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/lighting/current') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({ mode: 'static', active: true }),
          contentType: 'application/json',
        };
      }
      if (path === '/lighting/static/settings') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({ color: '#00aaff', brightness: 80 }),
          contentType: 'application/json',
        };
      }
      if (path === '/lighting/global-brightness') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({ value: 80, masterScalesDevices: true }),
          contentType: 'application/json',
        };
      }
      if (path === '/devices/lighting-devices/all') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            isInit: true,
            rgbRunning: true,
            devices: [
              {
                id: 'strip-1',
                name: 'Case Strip',
                type: 'strip',
                ledCount: 20,
                ledsOn: true,
                controlled: true,
                canvasX: 10,
                canvasY: 10,
                canvasW: 40,
                canvasH: 10,
                canvasRotation: 0,
              },
              {
                id: 'mb-1:z0',
                name: 'ARGB Header 1',
                type: 'motherboard',
                ledCount: 16,
                ledsOn: true,
                controlled: true,
                parentDeviceId: 'mb-1',
                deviceId: 'mb-1',
                zoneIndex: 0,
                zoneType: 'linear',
                zoneResizable: true,
                canvasX: 10,
                canvasY: 30,
                canvasW: 40,
                canvasH: 10,
                canvasRotation: 0,
              },
              {
                id: 'mb-1:z1',
                name: 'ARGB Header 2',
                type: 'motherboard',
                ledCount: 16,
                ledsOn: true,
                controlled: true,
                parentDeviceId: 'mb-1',
                deviceId: 'mb-1',
                zoneIndex: 1,
                zoneType: 'linear',
                zoneResizable: true,
                canvasX: 10,
                canvasY: 50,
                canvasW: 40,
                canvasH: 10,
                canvasRotation: 0,
              },
            ],
            groups: [
              { id: 'grp-1', name: 'Front Intake Group', members: ['fan-1'] },
            ],
            stacks: [],
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/devices/lighting-devices/pins') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            pins: {
              'strip-1': { mode: 'static', color: '#ff00aa' },
            },
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/devices/lighting-devices/color-adjust') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ adjustments: {} }), contentType: 'application/json' };
      }
      if (path === '/tryx/status') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            connected: true,
            state: {
              serial: 'TRYX-001',
              adbSerial: 'adb-001',
              portName: 'USB1',
              modelName: 'Tryx Panorama',
              productId: '0x1234',
              screenEnabled: true,
              brightness: 75,
              rotation: 0,
              currentMedia: 'preset-1',
              currentMediaIsCustom: false,
              lastConnectedMs: 1000,
              lastFrameMs: 1000,
            },
            mediaUsedBytes: 1024,
            mediaFileCount: 1,
            overlay: {
              items: [{ sensorId: 'cpu-temp', device: 'CPU', label: 'CPU Temp', x: 0.2, y: 0.3 }],
              font: 'Inter',
              size: 100,
              color: '#ffffff',
              align: 'left',
              docked: false,
            },
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/tryx/presets') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ presets: [] }), contentType: 'application/json' };
      }
      if (path === '/tryx/media' || path === '/tryx/split/media') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ media: [] }), contentType: 'application/json' };
      }
      if (path === '/streamdeck/decks') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            decks: [
              {
                serial: 'SD123',
                model: 'Stream Deck MK.2',
                displayName: 'Elgato Stream Deck MK.2',
                name: 'Desk Deck',
                connected: true,
                verified: true,
                rows: 3,
                cols: 5,
                keyCount: 15,
                keyPixels: 72,
                format: 'jpeg',
                brightness: 70,
                instanceId: 'streamdeck:SD123',
                orientation: 0,
              },
            ],
          }),
          contentType: 'application/json',
        };
      }
      if (path === '/deck/presets') {
        return { id: viewRequests.length, status: 200, body: JSON.stringify({ presets: [] }), contentType: 'application/json' };
      }
      if (path === '/deck/instances/streamdeck:SD123' || path === '/deck/instances/streamdeck%3ASD123') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({
            rows: 3,
            cols: 5,
            pages: [{ name: 'Page 1', buttons: {} }],
          }),
          contentType: 'application/json',
        };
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
    window.localStorage.clear();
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

  it('enforces global ReadOnlyProvider across all shared inputs, editors, canvas, context menus, and undo shortcut (H1, H3, M2)', () => {
    const onClick = vi.fn();
    const onAllowedClick = vi.fn();
    const onToggle = vi.fn();
    const onSlide = vi.fn();
    const onSelect = vi.fn();
    const onCheck = vi.fn();
    const onStep = vi.fn();
    const onDelete = vi.fn();
    const onSwatch = vi.fn();
    const onChip = vi.fn();
    const onIconPress = vi.fn();
    const onHsvCommit = vi.fn();
    const onColorSlot = vi.fn();
    const onGradCommit = vi.fn();
    const onEditText = vi.fn();
    const onEditNum = vi.fn();
    const onReorder = vi.fn();
    const onCurveChange = vi.fn();
    const onUndo = vi.fn();
    const onRedo = vi.fn();

    function UndoHarness() {
      useHistoryShortcut(onUndo, onRedo);
      return null;
    }

    const { transport } = createFakeAssistTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    const { container } = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <ToastProvider>
            <UndoHarness />
            <Button onClick={onClick}>Mutate</Button>
            <Button allowInReadOnly onClick={onAllowedClick}>Allowed</Button>
            <Toggle checked={false} onChange={onToggle} ariaLabel="Toggle test" />
            <Slider value={50} min={0} max={100} onChange={onSlide} ariaLabel="Slider test" />
            <Select value="a" onChange={onSelect} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} ariaLabel="Select test" />
            <Checkbox checked={false} onChange={onCheck} label="Check test" />
            <TextInput value="hello" ariaLabel="Text test" />
            <Stepper value={5} min={0} max={10} onChange={onStep} label="Step test" />
            <CardDeleteButton onDelete={onDelete} ariaLabel="Delete card" />
            <ColorSwatchButton color="#ff0000" ariaLabel="Color swatch" onClick={onSwatch} />
            <ChipGroup
              ariaLabel="Chip test"
              activeKey="a"
              onChange={onChip}
              options={[{ key: 'a', label: 'Alpha' }, { key: 'b', label: 'Beta' }]}
            />
            <IconLabelButton label="IconAction" onPress={onIconPress} />
            <HsvPicker value="#ff0000" onPreview={onHsvCommit} onCommit={onHsvCommit} />
            <ColorSlots colors={['#ff0000', '#00ff00']} activeIndex={0} onSelect={onColorSlot} slotLabel={(i) => `Slot ${i}`} />
            <GradientStopsEditor
              stops={[{ at: 0, color: '#ff0000' }, { at: 1, color: '#0000ff' }]}
              accent="#00aaff"
              onPreview={onGradCommit}
              onCommit={onGradCommit}
              minStops={2}
              maxStops={5}
            />
            <EditableText value="Fan 1" onCommit={onEditText} ariaLabel="Edit fan name" />
            <EditableNumber value={42} min={0} max={100} onCommit={onEditNum} ariaLabel="Edit fan duty" />
            <SortableList
              ids={['x', 'y']}
              onReorder={onReorder}
              renderRow={(id, args) => <div ref={args.ref} {...args.attributes} {...args.listeners} data-testid={`sort-${id}`}>{id}</div>}
            />
            <div data-testid="led-map-host">
              <LedMapEditor deviceId="d1" devices={[]} onClose={() => undefined} />
            </div>
            <CurveGraph
              points={[{ temp: 30, speed: 30 }, { temp: 80, speed: 100 }]}
              editable
              onChange={onCurveChange}
            />
            <DeviceCanvas
              devices={[{
                id: 'dev-1', name: 'Strip', type: 'strip', ledCount: 10,
                canvasX: 10, canvasY: 10, canvasW: 40, canvasH: 20, canvasRotation: 0,
                ledsOn: true, controlled: true,
              } as never]}
              selectedIds={new Set(['dev-1'])}
              primaryDeviceId="dev-1"
              onSelectDevice={() => undefined}
              onSetSelection={() => undefined}
              onCommitPositions={onClick}
            />
          </ToastProvider>
        </ReadOnlyProvider>
      </I18nProvider>,
    );

    // Every mutating control must be disabled or absent
    const mutateBtn = screen.getByRole('button', { name: 'Mutate' });
    const allowedBtn = screen.getByRole('button', { name: 'Allowed' });
    const toggleBtn = screen.getByRole('switch', { name: 'Toggle test' });
    const sliderInput = screen.getByRole('slider', { name: 'Slider test' });
    const selectBtn = screen.getByRole('button', { name: 'Select test' });
    const checkbox = screen.getByRole('checkbox', { name: 'Check test' });
    const textInput = screen.getByRole('textbox', { name: 'Text test' });
    const swatchBtn = screen.getByRole('button', { name: 'Color swatch' });
    const incBtn = screen.getByRole('button', { name: /increment|increase/i });
    const decBtn = screen.getByRole('button', { name: /decrement|decrease/i });
    const betaChip = screen.getByRole('radio', { name: 'Beta' });
    const iconActionBtn = screen.getByRole('button', { name: 'IconAction' });
    const slot1 = screen.getByRole('radio', { name: 'Slot 1' });

    expect(mutateBtn).toBeDisabled();
    expect(allowedBtn).not.toBeDisabled();
    expect(toggleBtn).toBeDisabled();
    expect(sliderInput).toBeDisabled();
    expect(selectBtn).toBeDisabled();
    expect(checkbox).toBeDisabled();
    expect(textInput).toBeDisabled();
    expect(incBtn).toBeDisabled();
    expect(decBtn).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Delete card' })).toBeNull();
    expect(swatchBtn).toBeDisabled();
    expect(betaChip).toBeDisabled();
    expect(iconActionBtn).toBeDisabled();
    expect(slot1).toBeDisabled();

    // Fire real user interactions and verify zero mutating callbacks fire
    fireEvent.click(mutateBtn);
    fireEvent.click(toggleBtn);
    fireEvent.change(sliderInput, { target: { value: '75' } });
    fireEvent.click(selectBtn);
    fireEvent.click(checkbox);
    fireEvent.click(incBtn);
    fireEvent.click(decBtn);
    fireEvent.click(swatchBtn);
    fireEvent.click(betaChip);
    fireEvent.pointerUp(iconActionBtn, { pointerType: 'mouse', button: 0 });
    fireEvent.click(iconActionBtn);
    fireEvent.click(slot1);
    fireEvent.click(screen.getByText('Fan 1'));
    fireEvent.click(screen.getByText('42'));

    // Global Cmd/Ctrl+Z must not fire undo/redo in assist view-only mode
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, metaKey: true });
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, metaKey: true, shiftKey: true });

    // LedMapEditor returns null in read-only mode
    expect(screen.getByTestId('led-map-host').innerHTML).toBe('');

    // Exercise pointer/drag/key events on HsvPicker, GradientStopsEditor, SortableList, CurveGraph, DeviceCanvas
    const hsvArea = container.querySelector('[class*="sv"], [class*="saturation"], [role="slider"][aria-label*="Hue" i]');
    if (hsvArea) {
      fireEvent.pointerDown(hsvArea, { clientX: 20, clientY: 20, button: 0, pointerId: 1 });
      fireEvent.pointerMove(hsvArea, { clientX: 40, clientY: 40, pointerId: 1 });
      fireEvent.pointerUp(hsvArea, { clientX: 40, clientY: 40, pointerId: 1 });
    }
    const gradBar = container.querySelector('[class*="gradient"], [class*="track"]');
    if (gradBar) {
      fireEvent.pointerDown(gradBar, { clientX: 30, clientY: 10, button: 0, pointerId: 1 });
      fireEvent.pointerMove(gradBar, { clientX: 60, clientY: 10, pointerId: 1 });
      fireEvent.pointerUp(gradBar, { clientX: 60, clientY: 10, pointerId: 1 });
    }
    const sortX = screen.getByTestId('sort-x');
    fireEvent.pointerDown(sortX, { clientX: 0, clientY: 0, button: 0, pointerId: 1 });
    fireEvent.pointerMove(sortX, { clientX: 0, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(sortX, { clientX: 0, clientY: 50, pointerId: 1 });

    const curveSvg = container.querySelector('svg');
    if (curveSvg) {
      fireEvent.pointerDown(curveSvg, { clientX: 40, clientY: 40, button: 0, pointerId: 1 });
      fireEvent.pointerMove(curveSvg, { clientX: 60, clientY: 20, pointerId: 1 });
      fireEvent.pointerUp(curveSvg, { clientX: 60, clientY: 20, pointerId: 1 });
      const curvePoint = curveSvg.querySelector('circle');
      if (curvePoint) {
        fireEvent.pointerDown(curvePoint, { clientX: 40, clientY: 40, button: 0, pointerId: 1 });
        fireEvent.pointerMove(curvePoint, { clientX: 60, clientY: 20, pointerId: 1 });
        fireEvent.pointerUp(curvePoint, { clientX: 60, clientY: 20, pointerId: 1 });
      }
    }

    // DeviceCanvas must not start a drag or open a context menu on right-click in read-only mode
    const deviceEl = container.querySelector('[class*="device"]');
    if (deviceEl) {
      fireEvent.pointerDown(deviceEl, { clientX: 15, clientY: 15, button: 0, pointerId: 1 });
      fireEvent.pointerMove(deviceEl, { clientX: 55, clientY: 55, pointerId: 1 });
      fireEvent.pointerUp(deviceEl, { clientX: 55, clientY: 55, pointerId: 1 });
      fireEvent.contextMenu(deviceEl);
    }
    expect(document.querySelector('[role="menu"]')).toBeNull();

    expect(onClick).not.toHaveBeenCalled();
    expect(onToggle).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(onCheck).not.toHaveBeenCalled();
    expect(onStep).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onSwatch).not.toHaveBeenCalled();
    expect(onChip).not.toHaveBeenCalled();
    expect(onIconPress).not.toHaveBeenCalled();
    expect(onHsvCommit).not.toHaveBeenCalled();
    expect(onColorSlot).not.toHaveBeenCalled();
    expect(onGradCommit).not.toHaveBeenCalled();
    expect(onEditText).not.toHaveBeenCalled();
    expect(onEditNum).not.toHaveBeenCalled();
    expect(onReorder).not.toHaveBeenCalled();
    expect(onCurveChange).not.toHaveBeenCalled();
    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();

    // Allowed button still fires
    fireEvent.click(allowedBtn);
    expect(onAllowedClick).toHaveBeenCalledTimes(1);
  });

  it('uninstalls transport when mount() container fails createRoot (L3)', () => {
    const { transport } = createFakeAssistTransport();
    expect(() => mount(null as unknown as HTMLElement, transport, FAKE_CONTEXT)).toThrow();
    expect(isAssistMode()).toBe(false);
  });

  it('renders AboutModal and ServiceRequired safely in assist mode without external links or 404 assets (H2)', () => {
    const { transport } = createFakeAssistTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    const onClose = vi.fn();
    const about = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <AboutModal open onClose={onClose} onCheckUpdate={() => undefined} />
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    expect(document.querySelector('img[src="/nexus-mark-color.png"]')).toBeNull();
    expect(document.querySelectorAll('a[target="_blank"]')).toHaveLength(0);
    const okBtn = screen.getByRole('button', { name: /ok|confirm\.ok/i });
    expect(okBtn).not.toBeDisabled();
    fireEvent.click(okBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
    about.unmount();

    const offline = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <ServiceRequired page="nexus" state="offline" />
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    expect(offline.container.querySelector('a[download]')).toBeNull();
    expect(offline.container.querySelector('a[href*="hellonexus.com"]')).toBeNull();
    offline.unmount();
  });

  it('degrades Never-GET views gracefully and does not schedule /preferences retries in useUiSettings (H3)', async () => {
    const { transport, viewRequests } = createFakeAssistTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    const panelDev = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <PanelDevicePage device={{ key: 'y70', name: 'Y70 Touch', shortName: 'Y70', connected: true } as never} />
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    expect(screen.getByText(/not shared in remote sessions|notSharedInRemoteSession/i)).toBeInTheDocument();
    panelDev.unmount();

    const keebDev = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <ToastProvider>
            <KeebDevicePage />
          </ToastProvider>
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    expect(keebDev.container.querySelector('section')).not.toBeNull();
    keebDev.unmount();

    const dashTab = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <UiSettingsProvider serviceOnline activeProfileId="p1">
            <ToastProvider>
              <DashboardTab serviceOnline />
            </ToastProvider>
          </UiSettingsProvider>
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    expect(screen.getByText(/not shared in remote sessions|notSharedInRemoteSession/i)).toBeInTheDocument();
    dashTab.unmount();

    const manualRgb = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <ManualRgbDevicesSection serviceOnline />
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    expect(screen.getByText(/not shared in remote sessions|notSharedInRemoteSession/i)).toBeInTheDocument();
    manualRgb.unmount();

    const monEvents = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <UiSettingsProvider serviceOnline activeProfileId="p1">
            <MonitoringEventsSettings />
          </UiSettingsProvider>
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    expect(screen.getByText(/not shared in remote sessions|notSharedInRemoteSession/i)).toBeInTheDocument();
    monEvents.unmount();

    const lcSection = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <UiSettingsProvider serviceOnline activeProfileId="p1">
            <ToastProvider>
              <LightingCoolingSection serviceOnline platform="windows" />
            </ToastProvider>
          </UiSettingsProvider>
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    expect(lcSection.container.textContent?.length).toBeGreaterThan(0);
    lcSection.unmount();

    // Mount UiSettingsProvider with a probe to prove hydrated === true immediately
    // and zero /preferences fetch or retry setTimeout is scheduled.
    function HydratedProbe() {
      const { hydrated } = useUiSettings();
      return <span data-testid="ui-hydrated">{hydrated ? 'yes' : 'no'}</span>;
    }
    const timerCountBefore = setTimeoutSpy.mock.calls.length;
    const probe = render(
      <UiSettingsProvider serviceOnline activeProfileId="p1">
        <HydratedProbe />
      </UiSettingsProvider>,
    );
    expect(screen.getByTestId('ui-hydrated').textContent).toBe('yes');
    expect(setTimeoutSpy.mock.calls.length).toBe(timerCountBefore);
    probe.unmount();

    // GET /preferences must never be sent or retried in assist mode
    expect(viewRequests.some((r) => r.path.startsWith('/preferences'))).toBe(false);
    setTimeoutSpy.mockRestore();
  });

  it('hides Never tabs in SettingsView and Never actions in GeneralTab while keeping Support Bundle export (H3, L1)', async () => {
    const { transport } = createFakeAssistTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    const settings = loadSettings();
    let settingsView!: ReturnType<typeof render>;
    await act(async () => {
      settingsView = render(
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
      await Promise.resolve();
    });
    expect(screen.queryByRole('tab', { name: /hotkeys/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /privacy/i })).toBeNull();
    settingsView.unmount();

    await act(async () => {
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
      await Promise.resolve();
    });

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

  it('blocks every mutating interaction across all allowed views (including Cooling, Lighting, Tryx, and Stream Deck) with unchanged DOM and zero non-View requests (H1, M1, M2)', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('ESCAPE: global fetch called while walking allowed views');
    });
    const wsSpy = vi.fn(() => {
      throw new Error('ESCAPE: global WebSocket called while walking allowed views');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    globalThis.WebSocket = wsSpy as unknown as typeof WebSocket;

    // Seed advanced mode so Cooling renders FanCard/FanGroupHeader and Lighting
    // renders StaticPickerCanvas/VerticalSlider/ZoneCard/MotherboardGroup.
    const baseSettings = loadSettings();
    saveSettings({
      ...baseSettings,
      general: {
        ...baseSettings.general,
        coolingDashboardMode: 'advanced',
        lightingDashboardMode: 'advanced',
      },
    });

    const allowedRoutes: Array<{ route: string; expectedText: RegExp; checkFixture?: (viewRoot: HTMLElement) => void }> = [
      { route: '/system/dashboard', expectedText: /not shared in remote sessions/i },
      { route: '/system/monitoring', expectedText: /summary|detailed|cpu|gpu/i },
      { route: '/system/diagnostics', expectedText: /health|summary|support bundle/i },
      {
        route: '/system/cooling',
        expectedText: /front intake|1,200|1200|cpu fan/i,
        checkFixture: (viewRoot) => {
          // M1: FanCard must render its duty bar and mode readout in assist mode,
          // and MenuArrowButton must be present outside [data-assist-allow].
          expect(viewRoot.querySelector('[class*="fanDutyBar"]')).not.toBeNull();
          expect(viewRoot.querySelector('[class*="fanModeSelect"]')).not.toBeNull();
          expect(viewRoot.querySelector('button[aria-haspopup="menu"]')).not.toBeNull();
        },
      },
      {
        route: '/system/lighting',
        expectedText: /case strip|argb header 1/i,
        checkFixture: (viewRoot) => {
          // H1 fixtures: StaticPickerCanvas, VerticalSlider, ZoneCard pin badge, MenuArrowButton
          expect(viewRoot.querySelector('button[aria-haspopup="menu"]')).not.toBeNull();
          expect(viewRoot.querySelector('[role="slider"]')).not.toBeNull();
        },
      },
      { route: '/system/devices', expectedText: /tryx panorama|stream deck|desk deck/i },
      { route: '/system/benchmark', expectedText: /results|benchmark/i },
      { route: '/system/profiles', expectedText: /default|profiles/i },
      { route: '/system/settings', expectedText: /language|general|support bundle/i },
      { route: '/system/device/curated-tryx', expectedText: /tryx|brightness|overlay|cpu temp/i },
      { route: '/system/device/streamdeck:SD123', expectedText: /device not connected/i },
    ];

    let totalNonAllowedTargetsTested = 0;

    for (const { route, expectedText, checkFixture } of allowedRoutes) {
      window.history.replaceState(null, '', route);
      const container = document.createElement('div');
      document.body.appendChild(container);
      const { transport, viewRequests } = createFakeAssistTransport();

      act(() => {
        handle = mount(container, transport, FAKE_CONTEXT);
      });

      // Wait for /ping to resolve AND the lazy view's own content inside
      // [data-testid="dashboard-view-content"] (scoped away from sidebar).
      await waitFor(
        () => {
          expect(screen.getByTestId('assist-banner')).toBeInTheDocument();
          expect(viewRequests.some((r) => r.path === '/ping')).toBe(true);
          const viewRoot = container.querySelector<HTMLElement>('[data-testid="dashboard-view-content"]');
          expect(viewRoot).not.toBeNull();
          expect(viewRoot!.textContent ?? '').toMatch(expectedText);
          checkFixture?.(viewRoot!);
        },
        { timeout: 6000 },
      );

      // Settle any post-load microtasks before snapshotting view DOM.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
      });

      const viewRoot = container.querySelector<HTMLElement>('[data-testid="dashboard-view-content"]')!;
      const snapshotPortaledCounts = () => ({
        menu: document.querySelectorAll('[role="menu"]').length,
        dialog: document.querySelectorAll('[role="dialog"]').length,
        alertdialog: document.querySelectorAll('[role="alertdialog"]').length,
        listbox: document.querySelectorAll('[role="listbox"]').length,
      });
      const snapshotControlValues = () =>
        Array.from(viewRoot.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')).map(
          (el) => ({
            tag: el.tagName,
            type: el instanceof HTMLInputElement ? el.type : '',
            value: el.value,
            checked: el instanceof HTMLInputElement ? el.checked : false,
          }),
        );

      const beforeHtml = viewRoot.innerHTML;
      const beforePortaled = snapshotPortaledCounts();
      const beforeValues = snapshotControlValues();

      // Collect every interactive / non-allowed target inside the view that is
      // NOT inside [data-assist-allow] or [data-assist-allow-self].
      const candidates = Array.from(
        viewRoot.querySelectorAll<HTMLElement>(
          'button, input, select, textarea, canvas, [role="slider"], [role="switch"], [role="radio"], [role="checkbox"], [role="button"], [data-menu-arrow], [data-no-dnd], [tabindex]',
        ),
      ).filter((el) => !el.closest('[data-assist-allow]') && !el.hasAttribute('data-assist-allow-self'));

      for (const el of candidates) {
        totalNonAllowedTargetsTested += 1;
        act(() => {
          el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
          el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
          el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
          el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
          el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
          el.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }));
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
          el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, bubbles: true, cancelable: true }));
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
        });
      }

      // L1: Flush microtasks and a timer turn before comparing post-event state.
      await act(async () => {
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      const afterHtml = viewRoot.innerHTML;
      const afterPortaled = snapshotPortaledCounts();
      const afterValues = snapshotControlValues();

      expect(afterPortaled, `Portaled overlay opened on ${route} in view-only assist mode`).toEqual(beforePortaled);
      expect(afterValues, `Form control value/checked mutated on ${route} in view-only assist mode`).toEqual(beforeValues);
      expect(afterHtml, `DOM mutated on ${route} in view-only assist mode`).toBe(beforeHtml);

      act(() => {
        handle?.unmount();
        handle = null;
      });
      container.remove();
    }

    // Also verify Stream Deck DeckGrid directly under the capture-phase guard
    // (GET /streamdeck/decks is Never on the service, so this proves DeckGrid
    // stays completely inert even if mounted with live slots).
    const removeGuard = installAssistInteractionGuard(() => true);
    const onDeckCell = vi.fn();
    const onDeckDelete = vi.fn();
    const deckView = render(
      <I18nProvider>
        <ReadOnlyProvider value={true}>
          <DeckGrid
            slots={[
              { label: 'Mute', action: { type: 'hotkey', keys: 'Ctrl+M' } },
              { label: 'Launch', action: { type: 'app', appId: 'obs' } },
              {},
            ] as never}
            cols={3}
            rows={1}
            selectable
            onCell={onDeckCell}
            onDeleteSlot={onDeckDelete}
          />
        </ReadOnlyProvider>
      </I18nProvider>,
    );
    const deckBeforeHtml = deckView.container.innerHTML;
    const deckButtons = Array.from(deckView.container.querySelectorAll<HTMLElement>('button'));
    expect(deckButtons.length).toBeGreaterThan(0);
    for (const btn of deckButtons) {
      totalNonAllowedTargetsTested += 1;
      act(() => {
        btn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
        btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
        btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        btn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        btn.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }));
        btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      });
    }
    expect(onDeckCell).not.toHaveBeenCalled();
    expect(onDeckDelete).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[role="menu"]').length).toBe(0);
    expect(deckView.container.innerHTML).toBe(deckBeforeHtml);
    deckView.unmount();
    removeGuard();

    // Proves the generic behavior test exercised real non-allowed targets across views.
    expect(totalNonAllowedTargetsTested).toBeGreaterThan(20);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
  }, 30_000);

  it('activating allowed view-only sites sends zero Change or Never requests and supports outside-click menu dismiss (M1, M3, L1)', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('ESCAPE: global fetch called while activating allowed sites');
    });
    const wsSpy = vi.fn(() => {
      throw new Error('ESCAPE: global WebSocket called while activating allowed sites');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    globalThis.WebSocket = wsSpy as unknown as typeof WebSocket;

    const baseSettings = loadSettings();
    saveSettings({
      ...baseSettings,
      general: {
        ...baseSettings.general,
        coolingDashboardMode: 'advanced',
        lightingDashboardMode: 'advanced',
      },
    });

    const routesToActivate = [
      { route: '/system/lighting', expectedText: /case strip|argb header 1/i },
      { route: '/system/cooling', expectedText: /front intake|cpu fan/i },
      { route: '/system/devices', expectedText: /tryx panorama/i },
      { route: '/system/diagnostics', expectedText: /health|summary|support bundle/i },
    ];

    let totalAllowedActivated = 0;

    for (const { route, expectedText } of routesToActivate) {
      window.history.replaceState(null, '', route);
      const container = document.createElement('div');
      document.body.appendChild(container);
      const { transport, viewRequests } = createFakeAssistTransport();
      const requestChangeSpy = vi.spyOn(transport, 'requestChange');

      act(() => {
        handle = mount(container, transport, FAKE_CONTEXT);
      });

      await waitFor(
        () => {
          const viewRoot = container.querySelector<HTMLElement>('[data-testid="dashboard-view-content"]');
          expect(viewRoot).not.toBeNull();
          expect(viewRoot!.textContent ?? '').toMatch(expectedText);
        },
        { timeout: 6000 },
      );

      // Verify TopBar overflow menu opens on click and closes on outside click over a non-allowed element (M3).
      const topBarMenuTrigger = container.querySelector<HTMLButtonElement>('header button[aria-haspopup="menu"][data-assist-allow="true"]');
      if (topBarMenuTrigger) {
        act(() => {
          fireEvent.click(topBarMenuTrigger);
        });
        expect(container.querySelector('[role="menu"]')).not.toBeNull();
        const outsideTarget = container.querySelector<HTMLElement>('[data-testid="dashboard-view-content"]')!;
        act(() => {
          outsideTarget.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
        });
        expect(container.querySelector('[role="menu"]')).toBeNull();
      }

      // Click every allowed control inside the view container (excluding End session / export triggers).
      const viewRoot = container.querySelector<HTMLElement>('[data-testid="dashboard-view-content"]')!;
      const allowedEls = Array.from(viewRoot.querySelectorAll<HTMLElement>('[data-assist-allow="true"]')).filter(
        (el) => !/end session|support bundle|download report/i.test(el.textContent ?? ''),
      );

      for (const el of allowedEls) {
        if (!el.isConnected) continue;
        // Skip disabled buttons
        if (el instanceof HTMLButtonElement && el.disabled) continue;
        totalAllowedActivated += 1;
        // For ChipGroup containers marked data-assist-allow="true", click each child chip button (e.g. 2D/3D ViewSwitch).
        const childChips = el.getAttribute('role') === 'radiogroup'
          ? Array.from(el.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled)'))
          : [el];
        for (const target of childChips) {
          if (!target.isConnected) continue;
          act(() => {
            target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
            target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
            target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
            target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
          });
        }
      }

      await act(async () => {
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 25));
      });

      expect(requestChangeSpy, `Change request sent by allowed site on ${route}`).not.toHaveBeenCalled();
      for (const req of viewRequests) {
        expect(
          matchAssistRouteCapability(req.method, req.path),
          `Non-View request ${req.method} ${req.path} sent on ${route}`,
        ).toBe('View');
      }

      act(() => {
        handle?.unmount();
        handle = null;
      });
      container.remove();
    }

    expect(totalAllowedActivated).toBeGreaterThan(5);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
  }, 30_000);
});
