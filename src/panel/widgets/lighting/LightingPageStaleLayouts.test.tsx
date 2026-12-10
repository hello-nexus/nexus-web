import type { ReactNode } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as lightingApi from '../../../api/lighting';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';
import { LightingPage } from './LightingPage';

const setModeMock = vi.hoisted(() => vi.fn());
const setRawSyncMock = vi.hoisted(() => vi.fn());
const profileRef = vi.hoisted(() => ({ current: 'old' }));
const devicesRef = vi.hoisted(() => ({ current: [] as unknown[] }));
const canvasDeviceIds = vi.hoisted(() => ({ current: [] as string[] }));
const canvasFocusIds = vi.hoisted(() => ({ current: [] as string[] }));
const canvasHidesFrames = vi.hoisted(() => ({ current: false }));
const canvasRotations = vi.hoisted(() => ({ current: {} as Record<string, number> }));
const socketState = vi.hoisted(() => ({ connected: true }));
const topicCallbacks = vi.hoisted(() => ({ current: {} as Record<string, Array<() => void>> }));

vi.mock('../../../hooks/useLightingSync', async (importOriginal) => ({
  // normalizeSync is the shared sync-string classifier; keep the real one so
  // the page maps modes the way production does.
  ...(await importOriginal<typeof import('../../../hooks/useLightingSync')>()),
  useLightingSync: () => ({
    mode: 'animate',
    setMode: setModeMock,
    rawSync: 'rainbow',
    setRawSync: setRawSyncMock,
    synced: true,
    paused: false,
  }),
}));

vi.mock('../../../hooks/useLightingFrames', () => ({
  useLightingFrames: () => ({ connected: false, live: false }),
}));

vi.mock('../../../hooks/useUsbDevices', () => ({
  useUsbDevices: () => ({ devices: [] }),
}));

vi.mock('../../../hooks/useAudioState', () => ({
  useAudioState: () => ({ current: null }),
}));

vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, _enabled: boolean, cb: () => void) => { (topicCallbacks.current[topic] ??= []).push(cb); },
  useMultiplex: () => ({ connected: socketState.connected }),
  useTopic: vi.fn(() => null),
}));

vi.mock('../../../lib/controlSync', () => ({
  publishControlSync: vi.fn(),
  subscribeControlSync: vi.fn(() => () => {}),
}));

vi.mock('../../../api/lighting', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../api/lighting')>();
  return {
    ...actual,
    fetchCurrentSync: vi.fn(() => Promise.resolve({ sync: profileRef.current === 'old' ? 'rainbow' : 'plasma' })),
    fetchAnimateDefaults: vi.fn(() => Promise.resolve(null)),
    cachedAnimateDefaults: vi.fn(() => null),
    fetchAnimateSettings: vi.fn(() => Promise.resolve(profileRef.current === 'old'
      ? makeAnimateSettings('rainbow', 41)
      : makeAnimateSettings('plasma', 77))),
    fetchStaticColor: vi.fn(() => Promise.resolve({ r: 10, g: 20, b: 30 })),
    fetchMusicReactive: vi.fn(() => Promise.resolve({ enabled: false })),
    fetchScreenEffect: vi.fn(() => Promise.resolve({ hue: 0, colorize: 0, saturation: 1, contrast: 1 })),
    fetchMediaEffect: vi.fn(() => Promise.resolve({ hue: 0, colorize: 0, saturation: 1, contrast: 1 })),
    fetchLightingDevices: vi.fn(() => Promise.resolve({ isInit: true, devices: devicesRef.current })),
    fetchLedMap: vi.fn(() => Promise.resolve(null)),
    fetchAvailableMappings: vi.fn(() => Promise.resolve(null)),
    setPins: vi.fn(() => Promise.resolve(true)),
    saveAnimateTemplates: vi.fn(() => Promise.resolve(null)),
    startAnimate: vi.fn(() => Promise.resolve(null)),
    startStatic: vi.fn(() => Promise.resolve(null)),
    startScreenMirror: vi.fn(() => Promise.resolve(null)),
    stopLighting: vi.fn(() => Promise.resolve(null)),
    setMusicReactive: vi.fn(() => Promise.resolve(null)),
    setLightingDevicePower: vi.fn(() => Promise.resolve(null)),
    setScreenEffect: vi.fn(() => Promise.resolve(null)),
    setMediaEffect: vi.fn(() => Promise.resolve(null)),
    saveDeviceLayout: vi.fn(() => Promise.resolve(null)),
    fetchLayoutPresets: vi.fn(() => Promise.resolve(null)),
    createLayoutPreset: vi.fn(() => Promise.resolve(null)),
    updateLayoutPreset: vi.fn(() => Promise.resolve(null)),
    deleteLayoutPreset: vi.fn(() => Promise.resolve(null)),
    setActiveLayoutPreset: vi.fn(() => Promise.resolve(null)),
    activateLayoutPreset: vi.fn(() => Promise.resolve(null)),
    applyDeviceLayouts: vi.fn(() => Promise.resolve(null)),
    resetDeviceLayouts: vi.fn(() => Promise.resolve(null)),
  };
});

vi.mock('../../../components/common/ViewHeader/ViewHeader', () => ({
  // Renders tabActions: the preset toolbar is handed to ViewHeader as a prop,
  // so a stub that drops its children would hide the thing under test.
  ViewHeader: ({ tabActions }: { tabActions?: ReactNode }) => (
    <div data-testid="view-header">{tabActions}</div>
  ),
}));

vi.mock('../../../components/views/ServiceRequired', () => ({
  ServiceRequired: () => <div data-testid="service-required" />,
}));


vi.mock('../../../components/common/DeviceCanvas/DeviceCanvas', () => ({
  // Two stand-ins for the canvas gestures that move the focus: a tap on empty
  // space, and a marquee that lands on one frame. Neither may touch the
  // device-list selection.
  DeviceCanvas: ({ devices, selectedIds, hideFrames, onSelectDevice, onSetSelection }: {
    devices: { id: string; canvasRotation?: number }[];
    selectedIds: Set<string>;
    hideFrames?: boolean;
    onSelectDevice: (id: string | null) => void;
    onSetSelection: (ids: Set<string>, primary: string | null) => void;
  }) => {
    canvasDeviceIds.current = devices.map(d => d.id);
    canvasRotations.current = Object.fromEntries(devices.map(d => [d.id, (d as { canvasRotation?: number }).canvasRotation ?? 0]));
    canvasFocusIds.current = [...selectedIds];
    canvasHidesFrames.current = !!hideFrames;
    return (
      <>
        <button type="button" data-testid="device-canvas" onClick={() => onSelectDevice(null)} />
        <button type="button" data-testid="canvas-marquee" onClick={() => onSetSelection(new Set(['dev-a']), 'dev-a')} />
      </>
    );
  },
}));

vi.mock('./page/AnimateGrid', () => ({
  AnimateGrid: ({ onSelect }: { onSelect: (key: string) => void }) => (
    <div data-testid="animate-grid"><button type="button" data-testid="pick-plasma" onClick={() => onSelect('plasma')} /></div>
  ),
}));

vi.mock('./lighting/FullscreenShader', () => ({
  FullscreenShader: () => null,
}));

vi.mock('./lighting/ModeControls', () => ({
  ModeControls: () => <div data-testid="mode-controls" />,
}));

vi.mock('./lighting/DevicePanel', () => ({
  DevicePanel: () => <div data-testid="device-panel" />,
}));

vi.mock('../../../components/common/FixLightingModal/FixLightingModal', () => ({
  FixLightingModal: ({ open, deviceName }: { open: boolean; deviceName?: string }) =>
    (open ? <div data-testid="fix-lighting" data-device={deviceName ?? ''} /> : null),
}));

vi.mock('./lighting/LedMapEditor', () => ({
  LedMapEditor: () => null,
}));


vi.mock('./lighting/EffectTab', () => ({
  EffectTab: () => <div data-testid="effect-tab" />,
}));

function makeAnimateSettings(effect: string, speed: number) {
  return {
    effect,
    states: {},
    templates: { [effect]: { selected: 0, slots: [{ speed, intensity: 1, hue: 0.25, colorize: 0.5, saturation: 1.1, contrast: 1.2, params: {} }] } },
  };
}

function card(id: string, rotation: number) {
  return { id, name: id, ledsOn: true, ledCount: 8, canvasX: 0, canvasY: 0, canvasW: 100, canvasH: 100, canvasRotation: rotation };
}

function listFor(profileId: string | undefined, rotation: number) {
  return { isInit: true, devices: [card('dev-a', rotation)], activeProfileId: profileId };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

const page = (profileId: string, onRefreshProfiles?: () => void) => (
  <UiSettingsProvider>
    <LightingPage serviceOnline serviceState={{ cooling: null, lighting: null, panel: null }} activeProfileId={profileId} onRefreshProfiles={onRefreshProfiles} />
  </UiSettingsProvider>
);

describe('LightingPage device list across profile switches', () => {
  beforeEach(() => {
    profileRef.current = 'old';
    canvasRotations.current = {};
    topicCallbacks.current = {};
    socketState.connected = true;
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('nexus_settings', JSON.stringify({ general: { lightingDashboardMode: 'advanced', coolingDashboardMode: 'advanced' } }));
  });

  type List = ReturnType<typeof listFor>;
  const fetchMock = () => vi.mocked(lightingApi.fetchLightingDevices);

  it('keeps the newer profile layouts when the older profile response resolves last', async () => {
    const first = deferred<List>();
    const second = deferred<List>();
    fetchMock().mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);

    const { rerender } = render(page('default'));
    await waitFor(() => expect(fetchMock()).toHaveBeenCalledTimes(1));
    rerender(page('ghost'));
    await waitFor(() => expect(fetchMock()).toHaveBeenCalledTimes(2));

    await act(async () => { second.resolve(listFor(undefined, 0)); });
    await waitFor(() => expect(canvasRotations.current['dev-a']).toBe(0));
    await act(async () => { first.resolve(listFor(undefined, 180)); });

    expect(canvasRotations.current['dev-a']).toBe(0);
  });

  it('drops a response read under another profile and re-reads profiles instead of waiting', async () => {
    // The page still shows 'default' after an out-of-band switch to 'ghost'.
    fetchMock().mockImplementation(() => Promise.resolve(listFor('ghost', 0)));
    const refreshProfiles = vi.fn();

    const { rerender } = render(page('default', refreshProfiles));

    await waitFor(() => expect(refreshProfiles).toHaveBeenCalled());
    expect(Object.keys(canvasRotations.current)).not.toContain('dev-a');

    rerender(page('ghost', refreshProfiles));

    await waitFor(() => expect(canvasRotations.current['dev-a']).toBe(0));
  });

  it('asks for exactly five profile re-reads, then applies the list as it would without the check', async () => {
    fetchMock().mockImplementation(() => Promise.resolve(listFor('ghost', 0)));
    const refreshProfiles = vi.fn();
    render(page('default', refreshProfiles));
    await waitFor(() => expect(refreshProfiles).toHaveBeenCalledTimes(1));

    for (let i = 0; i < 4; i++) {
      await act(async () => { for (const cb of topicCallbacks.current.lighting) cb(); });
    }

    expect(refreshProfiles).toHaveBeenCalledTimes(5);
    expect(Object.keys(canvasRotations.current)).not.toContain('dev-a');

    await act(async () => { for (const cb of topicCallbacks.current.lighting) cb(); });

    expect(refreshProfiles).toHaveBeenCalledTimes(5);
    await waitFor(() => expect(canvasRotations.current['dev-a']).toBe(0));
  });

  it('allows a new re-read after the page profile id changes', async () => {
    fetchMock().mockImplementation(() => Promise.resolve(listFor('ghost', 0)));
    const refreshProfiles = vi.fn();
    const { rerender } = render(page('default', refreshProfiles));
    await waitFor(() => expect(refreshProfiles).toHaveBeenCalledTimes(1));
    for (let i = 0; i < 5; i++) {
      await act(async () => { for (const cb of topicCallbacks.current.lighting) cb(); });
    }
    expect(refreshProfiles).toHaveBeenCalledTimes(5);

    rerender(page('other', refreshProfiles));

    await waitFor(() => expect(refreshProfiles).toHaveBeenCalledTimes(6));
  });

  it('refetches the list when the socket reopens', async () => {
    fetchMock().mockImplementation(() => Promise.resolve(listFor('ghost', 0)));
    socketState.connected = false;
    const { rerender } = render(page('ghost'));
    await waitFor(() => expect(canvasRotations.current['dev-a']).toBe(0));
    const before = fetchMock().mock.calls.length;

    fetchMock().mockImplementation(() => Promise.resolve(listFor('ghost', 90)));
    socketState.connected = true;
    const refreshProfiles = vi.fn();
    rerender(page('ghost', refreshProfiles));
    expect(refreshProfiles).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(fetchMock().mock.calls.length).toBeGreaterThan(before));
    await waitFor(() => expect(canvasRotations.current['dev-a']).toBe(90));
  });
});
