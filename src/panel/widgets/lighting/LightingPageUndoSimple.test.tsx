import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';
import * as lightingApi from '../../../api/lighting';
import { LightingPage } from './LightingPage';
import { clearHistorySessionStoresForTests } from '../../../hooks/historySessionStore';

// Rendered outside I18nProvider, so t() falls back to raw keys.

const prefs = vi.hoisted(() => ({ fetch: vi.fn() }));
const syncState = vi.hoisted(() => ({ mode: 'none', rawSync: '' }));
vi.mock('../../../hooks/useLightingSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useLightingSync')>()),
  useLightingSync: () => ({
    mode: syncState.mode,
    setMode: vi.fn(),
    rawSync: syncState.rawSync || syncState.mode,
    setRawSync: vi.fn(),
    synced: true,
    paused: false,
  }),
}));

vi.mock('../../../api/profiles', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/profiles')>()),
  fetchPreferences: prefs.fetch,
}));

vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: vi.fn(),
  useMultiplex: () => null,
  useTopic: vi.fn(() => null),
}));

vi.mock('../../../hooks/useLightingFrames', () => ({
  useLightingFrames: () => ({ connected: false, live: false }),
}));
vi.mock('../../../hooks/useUsbDevices', () => ({ useUsbDevices: () => ({ devices: [] }) }));
vi.mock('../../../hooks/useAudioState', () => ({ useAudioState: () => ({ current: null }) }));
vi.mock('../../../lib/controlSync', () => ({
  publishControlSync: vi.fn(),
  subscribeControlSync: vi.fn(() => () => {}),
}));

vi.mock('./page/FullscreenShader', () => ({ FullscreenShader: () => null }));
vi.mock('./page/ModeControls', () => ({ ModeControls: () => null }));
// Advanced-branch marker: the simple page never mounts the device rail.
vi.mock('./page/DevicePanel', () => ({ DevicePanel: () => <div data-testid="device-panel" /> }));
vi.mock('./page/LedMapEditor', () => ({ LedMapEditor: () => null }));
vi.mock('./page/EffectTab', () => ({ EffectTab: () => null }));
vi.mock('../../../components/views/ServiceRequired', () => ({ ServiceRequired: () => null }));
vi.mock('../../../components/common/DeviceCanvas/DeviceCanvas', () => ({ DeviceCanvas: () => null }));

vi.mock('../../../api/lighting', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../api/lighting')>();
  return {
    ...actual,
    fetchCurrentSync: vi.fn(() => Promise.resolve({ sync: 'none' })),
    fetchAnimateSettings: vi.fn(() => Promise.resolve({ effect: 'rainbow', states: {}, templates: {} })),
    fetchStaticSettings: vi.fn(() => Promise.resolve({ effect: 'gradientlinear', states: {} })),
    fetchAnimateDefaults: vi.fn(() => Promise.resolve({})),
    cachedAnimateDefaults: vi.fn(() => null),
    fetchMusicReactive: vi.fn(() => Promise.resolve({ enabled: false })),
    fetchScreenEffect: vi.fn(() => Promise.resolve({ hue: 0, colorize: 0, saturation: 1, contrast: 1 })),
    fetchMediaEffect: vi.fn(() => Promise.resolve({ hue: 0, colorize: 0, saturation: 1, contrast: 1 })),
    fetchLightingDevices: vi.fn(() => Promise.resolve({
      isInit: true,
      devices: [
        { id: 'dev-1', name: 'Strip', ledsOn: true, ledCount: 8, x: 0, y: 0, w: 1, h: 1 },
        { id: 'dev-2', name: 'Fan', ledsOn: true, ledCount: 8, controlled: false, x: 0, y: 0, w: 1, h: 1 },
      ],
    })),
    fetchLedMap: vi.fn(() => Promise.resolve(null)),
    fetchAvailableMappings: vi.fn(() => Promise.resolve(null)),
    fetchLayoutPresets: vi.fn(() => Promise.resolve(null)),
    saveAnimateTemplates: vi.fn(() => Promise.resolve(null)),
    startAnimate: vi.fn(() => Promise.resolve(null)),
    setAnimateSimple: vi.fn(() => Promise.resolve(null)),
    startStatic: vi.fn(() => Promise.resolve(null)),
    stopLighting: vi.fn(() => Promise.resolve(null)),
    setMusicReactive: vi.fn(() => Promise.resolve(null)),
    setPins: vi.fn(() => Promise.resolve(true)),
    fetchPins: vi.fn(() => Promise.resolve({})),
    setLightingDeviceControlled: vi.fn(() => Promise.resolve(null)),
  };
});

const serviceState = { cooling: null, lighting: null, panel: null } as never;

function renderPage() {
  return render(
    <UiSettingsProvider>
      <LightingPage serviceOnline serviceState={serviceState} activeProfileId="p1" />
    </UiSettingsProvider>,
  );
}

const slot = (speed: number) => ({ speed, intensity: 1, hue: 0, colorize: 0, saturation: 1, contrast: 1, params: {} });
const cmdZ = () => fireEvent.keyDown(window, { code: 'KeyZ', ctrlKey: true, metaKey: true });
// An edit before the animate settings have landed records no templates, by design.
const hydrated = async () => {
  await waitFor(() => expect(vi.mocked(lightingApi.fetchLightingDevices)).toHaveBeenCalled());
  await Promise.all(vi.mocked(lightingApi.fetchAnimateSettings).mock.results.map(r => r.value));
  await waitFor(() => new Promise<void>(resolve => setTimeout(resolve, 0)));
};

describe('LightingPage simple mode undo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearHistorySessionStoresForTests();
    prefs.fetch.mockResolvedValue(null);
    vi.mocked(lightingApi.fetchStaticSettings).mockResolvedValue({ effect: 'gradientlinear', states: {} });
    vi.mocked(lightingApi.fetchAnimateDefaults).mockResolvedValue({});
    vi.mocked(lightingApi.saveAnimateTemplates).mockResolvedValue({ error: false, msg: '' } as never);
    vi.mocked(lightingApi.startAnimate).mockResolvedValue(null as never);
    localStorage.clear();
    syncState.mode = 'animate';
    syncState.rawSync = 'rainbow';
  });

  it('undoes the reverse switch: the switch and the running direction go back', async () => {
    vi.mocked(lightingApi.fetchAnimateSettings).mockResolvedValue({ effect: 'rainbow', states: {}, templates: {} } as never);
    renderPage();
    await hydrated();
    fireEvent.click(screen.getByRole('switch', { name: 'lighting.simple.reverse' }));
    await waitFor(() => expect(vi.mocked(lightingApi.startAnimate)).toHaveBeenCalledWith('rainbow', -50, 1, 0, 0, 1, 1, {}, true, undefined, true));
    expect(screen.getByRole('switch', { name: 'lighting.simple.reverse' })).toBeChecked();

    vi.mocked(lightingApi.startAnimate).mockClear();
    cmdZ();
    await waitFor(() => expect(vi.mocked(lightingApi.startAnimate)).toHaveBeenCalledWith('rainbow', 50, 1, 0, 0, 1, 1, {}, true, undefined, true));
    expect(screen.getByRole('switch', { name: 'lighting.simple.reverse' })).not.toBeChecked();
  });

  it('re-tapping the running tile and undoing puts the hardware back on the preset it had', async () => {
    // The service keeps what was saved, so a refetch returns it instead of the starting presets.
    let stored: Record<string, unknown> = { sharplines: { selected: 1, slots: [slot(30), slot(60), slot(60), slot(60)] } };
    vi.mocked(lightingApi.fetchAnimateSettings).mockImplementation(() => Promise.resolve({ effect: 'sharplines', states: {}, templates: stored }) as never);
    vi.mocked(lightingApi.saveAnimateTemplates).mockImplementation(t => { stored = t as Record<string, unknown>; return Promise.resolve({ error: false, msg: '' }) as never; });
    syncState.rawSync = 'sharplines';
    const { container } = renderPage();
    await hydrated();
    // Slot 1 is selected, so simple mode does not mark the tile as running until it is tapped.
    await waitFor(() => expect(container.querySelector('[data-effect-key="sharplines"]')).not.toBeNull());
    fireEvent.click(container.querySelector('[data-effect-key="sharplines"]') as HTMLButtonElement);
    await waitFor(() => expect(vi.mocked(lightingApi.startAnimate).mock.calls.at(-1)?.[1]).toBe(30));
    await waitFor(() => expect(vi.mocked(lightingApi.saveAnimateTemplates).mock.calls.length).toBeGreaterThan(0));

    vi.mocked(lightingApi.startAnimate).mockClear();
    vi.mocked(lightingApi.saveAnimateTemplates).mockClear();
    cmdZ();
    await waitFor(() => expect((vi.mocked(lightingApi.saveAnimateTemplates).mock.calls.at(-1)![0] as Record<string, { selected: number }>).sharplines.selected).toBe(1));
    await waitFor(() => expect(vi.mocked(lightingApi.startAnimate).mock.calls.at(-1)?.[1]).toBe(60));
  });
});
