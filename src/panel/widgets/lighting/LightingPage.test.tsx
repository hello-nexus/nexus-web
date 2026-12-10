import type { ReactNode } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as lightingApi from '../../../api/lighting';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';
import { LightingPage } from './LightingPage';

const setModeMock = vi.hoisted(() => vi.fn());
const setRawSyncMock = vi.hoisted(() => vi.fn());
const profileRef = vi.hoisted(() => ({ current: 'old' }));
const devicesRef = vi.hoisted(() => ({ current: [] as unknown[] }));
const canvasDeviceIds = vi.hoisted(() => ({ current: [] as string[] }));
const canvasFocusIds = vi.hoisted(() => ({ current: [] as string[] }));
const canvasHidesFrames = vi.hoisted(() => ({ current: false }));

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
  useTopicCallback: vi.fn(),
  useMultiplex: () => null,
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
    devices: { id: string }[];
    selectedIds: Set<string>;
    hideFrames?: boolean;
    onSelectDevice: (id: string | null) => void;
    onSetSelection: (ids: Set<string>, primary: string | null) => void;
  }) => {
    canvasDeviceIds.current = devices.map(d => d.id);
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
    templates: {
      [effect]: {
        selected: 0,
        slots: [{
          speed,
          intensity: 1,
          hue: 0.25,
          colorize: 0.5,
          saturation: 1.1,
          contrast: 1.2,
          params: { u_zoom: 2 },
        }],
      },
    },
  };
}

describe('LightingPage profile switching', () => {
  beforeEach(() => {
    profileRef.current = 'old';
    vi.clearAllMocks();
    localStorage.clear();
    // These tests exercise the advanced page; the fresh-install default is simple.
    localStorage.setItem('nexus_settings', JSON.stringify({ general: { lightingDashboardMode: 'advanced', coolingDashboardMode: 'advanced' } }));
  });

  it('replays the freshly loaded profile effect instead of stale rawSync', async () => {
    const { rerender } = render(
      <UiSettingsProvider>
        <LightingPage serviceOnline serviceState={{ cooling: null, lighting: null, panel: null }} activeProfileId="old" />
      </UiSettingsProvider>,
    );

    await waitFor(() => {
      expect(lightingApi.startAnimate).toHaveBeenCalledWith(
        'rainbow',
        41,
        1,
        0.25,
        0.5,
        1.1,
        1.2,
        expect.objectContaining({ u_zoom: 2 }),
        false,
        undefined,
        false,
      );
    });
    vi.mocked(lightingApi.startAnimate).mockClear();

    profileRef.current = 'new';
    rerender(
      <UiSettingsProvider>
        <LightingPage serviceOnline serviceState={{ cooling: null, lighting: null, panel: null }} activeProfileId="new" />
      </UiSettingsProvider>,
    );

    await waitFor(() => {
      expect(lightingApi.startAnimate).toHaveBeenCalledWith(
        'plasma',
        77,
        1,
        0.25,
        0.5,
        1.1,
        1.2,
        expect.objectContaining({ u_zoom: 2 }),
        false,
        undefined,
        false,
      );
    });

    expect(vi.mocked(lightingApi.startAnimate).mock.calls.some(call => call[0] === 'rainbow')).toBe(false);
  });
});

describe('LightingPage preset toolbar placement', () => {
  beforeEach(() => {
    profileRef.current = 'old';
    vi.clearAllMocks();
    localStorage.clear();
    // These tests exercise the advanced page; the fresh-install default is simple.
    localStorage.setItem('nexus_settings', JSON.stringify({ general: { lightingDashboardMode: 'advanced', coolingDashboardMode: 'advanced' } }));
  });

  // Layout presets carry device geometry, so the control heads the device rail
  // rather than the effect dock it used to share with the device list.
  it('renders the preset toolbar at the top of the device rail', async () => {
    // t() is unmocked here and echoes keys, so queries name the key.
    const { findByLabelText } = render(
      <UiSettingsProvider>
        <LightingPage serviceOnline serviceState={{ cooling: null, lighting: null, panel: null }} activeProfileId="old" />
      </UiSettingsProvider>,
    );

    expect(await findByLabelText('lighting.layoutPresets.placeholder')).toBeTruthy();
  });
});

describe('LightingPage fix lighting link', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('nexus_settings', JSON.stringify({ general: { lightingDashboardMode: 'advanced', coolingDashboardMode: 'advanced' } }));
  });

  it('opens the Fix lighting modal from the link closing the devices list, with no device named', async () => {
    const { findByRole, queryByTestId, getByTestId } = render(
      <UiSettingsProvider>
        <LightingPage serviceOnline serviceState={{ cooling: null, lighting: null, panel: null }} activeProfileId="old" onSectionNavigate={() => {}} />
      </UiSettingsProvider>,
    );

    expect(queryByTestId('fix-lighting')).toBeNull();
    const link = await findByRole('button', { name: 'lighting.fix.link' });
    const smartLights = await findByRole('button', { name: 'smartLights.title' });
    expect(link.closest('aside')).not.toBeNull();
    expect(link.closest('aside')).toBe(smartLights.closest('aside'));
    expect(smartLights.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.querySelector('svg')).not.toBeNull();
    fireEvent.click(link);
    expect(getByTestId('fix-lighting').getAttribute('data-device')).toBe('');
  });
});

function makeDevice(id: string, name: string) {
  return {
    id,
    name,
    ledsOn: true,
    ledCount: 8,
    canvasX: 0,
    canvasY: 0,
    canvasW: 10,
    canvasH: 10,
    canvasRotation: 0,
  };
}

// With nothing selected the page means "all devices": the canvas draws every
// one of them, focused, and a pick would be global. Selecting narrows it.
describe('LightingPage selection in a drive-everything mode', () => {
  beforeEach(() => {
    profileRef.current = 'old';
    devicesRef.current = [makeDevice('dev-a', 'Device A'), makeDevice('dev-b', 'Device B')];
    canvasDeviceIds.current = [];
    canvasFocusIds.current = [];
    vi.clearAllMocks();
    localStorage.clear();
    // These tests exercise the advanced page; the fresh-install default is simple.
    localStorage.setItem('nexus_settings', JSON.stringify({ general: { lightingDashboardMode: 'advanced', coolingDashboardMode: 'advanced' } }));
  });

  const renderPage = () => render(
    <UiSettingsProvider>
      <LightingPage serviceOnline serviceState={{ cooling: null, lighting: null, panel: null }} activeProfileId="old" />
    </UiSettingsProvider>,
  );

  it('starts with no selection, saying how many devices a pick changes and drawing every device with no frame', async () => {
    const { findByLabelText, findByText, queryByLabelText } = renderPage();

    // Nothing was seeded: the one toggle offers select all, not select none.
    const selectAll = await findByLabelText('lighting.pane.selectAllControlled');
    await waitFor(() => expect(canvasDeviceIds.current).toEqual(['dev-a', 'dev-b']));
    expect(canvasFocusIds.current).toEqual([]);
    expect(canvasHidesFrames.current).toBe(true);
    expect(selectAll).not.toBeDisabled();
    expect(queryByLabelText('lightingOnboarding.selectNone')).toBeNull();
    expect(await findByText('lighting.pane.appliesDevices.other')).toBeTruthy();
  });

  it('clears the keys of the old per-device-pick model', async () => {
    localStorage.setItem('nexus.lighting.selectedDevices', JSON.stringify(['dev-a']));
    localStorage.setItem('nexus.lighting.devicePicks', JSON.stringify({ 'dev-a': { key: 'flat:red-3' } }));
    localStorage.setItem('nexus.lighting.selectionSeeded', 'true');
    const { findByLabelText } = renderPage();

    expect(await findByLabelText('lighting.pane.selectAllControlled')).not.toBeDisabled();
    for (const key of ['nexus.lighting.selectedDevices', 'nexus.lighting.devicePicks', 'nexus.lighting.selectionSeeded']) {
      expect(localStorage.getItem(key)).toBeNull();
    }
  });

  it('restores the selection after navigating away and back', async () => {
    const first = renderPage();
    fireEvent.click(await first.findByLabelText('lighting.pane.selectAllControlled'));
    await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a', 'dev-b']));
    first.unmount();

    canvasFocusIds.current = [];
    const second = renderPage();
    await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a', 'dev-b']));
    expect(await second.findByLabelText('lightingOnboarding.selectNone')).not.toBeDisabled();
  });

  it('stores the selection and restores one that only storage holds, as after a restart', async () => {
    const first = renderPage();
    fireEvent.click(await first.findByLabelText('lighting.pane.selectAllControlled'));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('nexus.lighting.pinSelection')!)).toEqual(['dev-a', 'dev-b']));
    first.unmount();

    canvasFocusIds.current = [];
    localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['dev-b']));
    renderPage();
    await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-b']));
  });

  const GRACE_MS = 60_000;
  // Resolves once the refetch the topic frame starts has landed in the page.
  const fireDevicesTopic = async () => {
    const call = vi.mocked(useTopicCallback).mock.calls.filter(c => c[0] === 'devices').at(-1)!;
    await act(async () => { (call[2] as () => void)(); });
  };
  const advanceClock = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const storedSelection = () => JSON.parse(localStorage.getItem('nexus.lighting.pinSelection')!);

  describe('absent selected devices', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
    afterEach(() => { vi.useRealTimers(); });

    it('keeps a device that vanishes for a few seconds and returns', async () => {
      localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['dev-a', 'dev-b']));
      renderPage();
      await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a', 'dev-b']));

      devicesRef.current = [makeDevice('dev-a', 'Device A')];
      await fireDevicesTopic();
      expect(canvasDeviceIds.current).toEqual(['dev-a']);
      advanceClock(3000);
      await fireDevicesTopic();
      expect(storedSelection()).toEqual(['dev-a', 'dev-b']);

      devicesRef.current = [makeDevice('dev-a', 'Device A'), makeDevice('dev-b', 'Device B')];
      await fireDevicesTopic();
      expect(canvasFocusIds.current).toEqual(['dev-a', 'dev-b']);
    });

    it('drops a device that stays absent past the grace window, and its primary', async () => {
      localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['dev-a', 'gone']));
      localStorage.setItem('nexus.lighting.primaryDevice', JSON.stringify('gone'));
      const { findByLabelText } = renderPage();

      await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a']));
      expect(await findByLabelText('lighting.pane.selectAllControlled')).not.toBeDisabled();
      expect(storedSelection()).toEqual(['dev-a', 'gone']);

      // Steady refreshes, each inside the per-refresh step cap, add up to the window.
      for (let i = 0; i < 4; i++) { advanceClock(GRACE_MS / 4); await fireDevicesTopic(); }
      expect(storedSelection()).toEqual(['dev-a']);
      expect(JSON.parse(localStorage.getItem('nexus.lighting.primaryDevice')!)).toBeNull();
    });

    it('does not count a sleep between two refreshes as time absent', async () => {
      localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['dev-a', 'dev-b']));
      renderPage();
      await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a', 'dev-b']));

      devicesRef.current = [makeDevice('dev-a', 'Device A')];
      await fireDevicesTopic();
      advanceClock(8 * 60 * 60 * 1000);
      await fireDevicesTopic();
      expect(storedSelection()).toEqual(['dev-a', 'dev-b']);
    });

    it('keeps a device absent at mount that appears within the grace window', async () => {
      devicesRef.current = [makeDevice('dev-a', 'Device A')];
      localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['dev-a', 'dev-b']));
      renderPage();
      await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a']));

      // 45 s absent, short of the window.
      for (let i = 0; i < 3; i++) { advanceClock(15_000); await fireDevicesTopic(); }
      devicesRef.current = [makeDevice('dev-a', 'Device A'), makeDevice('dev-b', 'Device B')];
      await fireDevicesTopic();
      expect(canvasFocusIds.current).toEqual(['dev-a', 'dev-b']);

      // Reappearing reset the clock: another 45 s absent would pass 60 s only if it had carried over.
      devicesRef.current = [makeDevice('dev-a', 'Device A')];
      await fireDevicesTopic();
      for (let i = 0; i < 3; i++) { advanceClock(15_000); await fireDevicesTopic(); }
      expect(storedSelection()).toEqual(['dev-a', 'dev-b']);
    });

    it('keeps an absent selected device through a selection edit, and select none clears it', async () => {
      devicesRef.current = [makeDevice('dev-a', 'Device A'), makeDevice('dev-c', 'Device C')];
      localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['dev-a', 'dev-b']));
      const { findByLabelText } = renderPage();
      await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a']));

      fireEvent.click(await findByLabelText('lighting.pane.selectAllControlled'));
      await waitFor(() => expect(canvasFocusIds.current.sort()).toEqual(['dev-a', 'dev-c']));
      expect(storedSelection().sort()).toEqual(['dev-a', 'dev-b', 'dev-c']);

      devicesRef.current = [makeDevice('dev-a', 'Device A'), makeDevice('dev-b', 'Device B'), makeDevice('dev-c', 'Device C')];
      await fireDevicesTopic();
      expect(canvasFocusIds.current.sort()).toEqual(['dev-a', 'dev-b', 'dev-c']);

      devicesRef.current = [makeDevice('dev-a', 'Device A'), makeDevice('dev-c', 'Device C')];
      await fireDevicesTopic();
      fireEvent.click(await findByLabelText('lightingOnboarding.selectNone'));
      await waitFor(() => expect(storedSelection()).toEqual([]));
    });

    it('treats a selection of only absent devices as nothing selected', async () => {
      localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['gone']));
      const { findByTestId } = renderPage();

      await waitFor(() => expect(canvasDeviceIds.current).toEqual(['dev-a', 'dev-b']));
      expect(canvasHidesFrames.current).toBe(true);
      expect(canvasFocusIds.current).toEqual([]);

      vi.mocked(lightingApi.startAnimate).mockClear();
      fireEvent.click(await findByTestId('pick-plasma'));
      await waitFor(() => expect(lightingApi.startAnimate).toHaveBeenCalled());
      expect(lightingApi.setPins).not.toHaveBeenCalled();
    });
  });

  it('offers select all/none, and clearing the selection draws every device again', async () => {
    const { findByLabelText } = renderPage();

    fireEvent.click(await findByLabelText('lighting.pane.selectAllControlled'));
    await waitFor(() => expect(canvasDeviceIds.current).toEqual(['dev-a', 'dev-b']));
    expect(await findByLabelText('lightingOnboarding.selectNone')).not.toBeDisabled();

    fireEvent.click(await findByLabelText('lightingOnboarding.selectNone'));
    await waitFor(() => expect(canvasDeviceIds.current).toEqual(['dev-a', 'dev-b']));
    expect(await findByLabelText('lighting.pane.selectAllControlled')).not.toBeDisabled();
  });

  it('select all includes a device with its lights off', async () => {
    devicesRef.current = [makeDevice('dev-a', 'Device A'), { ...makeDevice('dev-b', 'Device B'), ledsOn: false }];
    const { findByLabelText } = renderPage();

    fireEvent.click(await findByLabelText('lighting.pane.selectAllControlled'));

    await waitFor(() => expect(canvasDeviceIds.current).toEqual(['dev-a', 'dev-b']));
    expect(await findByLabelText('lightingOnboarding.selectNone')).toBeTruthy();
  });

  it('the one header toggle swaps between select all and select none', async () => {
    const { findByLabelText, queryByLabelText } = renderPage();

    fireEvent.click(await findByLabelText('lighting.pane.selectAllControlled'));
    await waitFor(() => expect(storedSelection()).toEqual(['dev-a', 'dev-b']));
    expect(queryByLabelText('lighting.pane.selectAllControlled')).toBeNull();

    fireEvent.click(await findByLabelText('lightingOnboarding.selectNone'));
    await waitFor(() => expect(storedSelection()).toEqual([]));
    expect(await findByLabelText('lighting.pane.selectAllControlled')).toBeTruthy();
  });

  it('folds every device group from one header button and opens them all again', async () => {
    devicesRef.current = ['0', '1'].map(i => ({ ...makeDevice(`openrgb-C000-${i}`, `Board - ${i}`), parentDeviceId: 'openrgb-C000', zoneIndex: 0, deviceId: `openrgb-C000-${i}` }));
    const { findByLabelText } = renderPage();

    fireEvent.click(await findByLabelText('lighting.pane.collapseGroups'));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('lighting.collapsedDeviceGroups')!)).toEqual(['mb:openrgb-C000']));

    fireEvent.click(await findByLabelText('lighting.pane.expandGroups'));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('lighting.collapsedDeviceGroups')!)).toEqual([]));
    expect(await findByLabelText('lighting.pane.collapseGroups')).toBeTruthy();
  });

  it('has no group button while the list holds no group', async () => {
    const { findByLabelText, queryByLabelText } = renderPage();
    await findByLabelText('lighting.pane.selectAllControlled');
    expect(queryByLabelText('lighting.pane.collapseGroups')).toBeNull();
    expect(queryByLabelText('lighting.pane.expandGroups')).toBeNull();
  });

  it('the collapsed strip shows the device count the expanded title shows, not the selection', async () => {
    localStorage.setItem('nexus.lighting.devicesCollapsed', 'true');
    localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['dev-b']));
    const { findByRole, getByRole } = renderPage();
    await findByRole('button', { name: 'Device A' });
    const strip = getByRole('list', { name: 'lighting.rightPane.devices' }).parentElement!;
    expect(strip.firstElementChild!.textContent).toBe(String(devicesRef.current.length));
  });

  it('a square in the collapsed strip opens the Devices column with only that device selected', async () => {
    localStorage.setItem('nexus.lighting.devicesCollapsed', 'true');
    localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['dev-b']));
    const { findByRole } = renderPage();

    fireEvent.click(await findByRole('button', { name: 'Device A' }));
    await waitFor(() => expect(localStorage.getItem('nexus.lighting.devicesCollapsed')).toBe('false'));
    expect(storedSelection()).toEqual(['dev-a']);
  });

  it('a square for a card that refuses clicks opens the rail and leaves the selection alone', async () => {
    localStorage.setItem('nexus.lighting.devicesCollapsed', 'true');
    localStorage.setItem('nexus.lighting.pinSelection', JSON.stringify(['dev-b']));
    devicesRef.current = [
      makeDevice('dev-a', 'Device A'), makeDevice('dev-b', 'Device B'),
      { ...makeDevice('dev-dark', 'Dark'), ledCount: 0 },
      { ...makeDevice('dev-page', 'On Page'), devicePageReason: 'curated' },
    ];
    const { findByRole } = renderPage();

    fireEvent.click(await findByRole('button', { name: 'Dark' }));
    await waitFor(() => expect(localStorage.getItem('nexus.lighting.devicesCollapsed')).toBe('false'));
    expect(storedSelection()).toEqual(['dev-b']);
  });

  it('a square opens only the groups holding its device', async () => {
    localStorage.setItem('nexus.lighting.devicesCollapsed', 'true');
    localStorage.setItem('lighting.collapsedDeviceGroups', JSON.stringify(['mb:openrgb-C000', 'other']));
    devicesRef.current = ['0', '1'].map(i => ({ ...makeDevice(`openrgb-C000-${i}`, `Board - ${i}`), parentDeviceId: 'openrgb-C000', zoneIndex: 0, deviceId: `openrgb-C000-${i}` }));
    const { findByRole } = renderPage();

    fireEvent.click(await findByRole('button', { name: 'Board - 1' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('lighting.collapsedDeviceGroups')!)).toEqual(['other']));
    expect(storedSelection()).toEqual(['openrgb-C000-1']);
  });

  it('hides the group button while a search is active', async () => {
    devicesRef.current = ['0', '1'].map(i => ({ ...makeDevice(`openrgb-C000-${i}`, `Board - ${i}`), parentDeviceId: 'openrgb-C000', zoneIndex: 0, deviceId: `openrgb-C000-${i}` }));
    const { findByLabelText, findByPlaceholderText, queryByLabelText } = renderPage();
    await findByLabelText('lighting.pane.collapseGroups');
    fireEvent.click(await findByLabelText('lighting.devices.search'));
    fireEvent.change(await findByPlaceholderText('lighting.devices.searchPlaceholder'), { target: { value: 'Board' } });
    await waitFor(() => expect(queryByLabelText('lighting.pane.collapseGroups')).toBeNull());
  });

  it('keeps every selected frame drawn when a canvas click clears the focus', async () => {
    const { findByTestId, findByLabelText } = renderPage();

    fireEvent.click(await findByLabelText('lighting.pane.selectAllControlled'));
    const canvas = await findByTestId('device-canvas');
    await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a', 'dev-b']));

    fireEvent.click(canvas);

    // Focus empties (every frame recedes), the frames themselves stay drawn,
    // and the device list keeps its selection - "select none" is still live.
    await waitFor(() => expect(canvasFocusIds.current).toEqual([]));
    expect(canvasDeviceIds.current).toEqual(['dev-a', 'dev-b']);
    expect(await findByLabelText('lightingOnboarding.selectNone')).not.toBeDisabled();
  });

  it('narrows the focus on a canvas marquee, and hands it back on a list change', async () => {
    const { findByTestId, findByLabelText } = renderPage();

    fireEvent.click(await findByLabelText('lighting.pane.selectAllControlled'));
    const marquee = await findByTestId('canvas-marquee');
    await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a', 'dev-b']));

    fireEvent.click(marquee);

    // Focus narrows to the swept frame; both frames stay drawn.
    await waitFor(() => expect(canvasFocusIds.current).toEqual(['dev-a']));
    expect(canvasDeviceIds.current).toEqual(['dev-a', 'dev-b']);

    // A device-list change owns the focus again, rather than leaving it stuck
    // on what the marquee swept: nothing selected focuses nothing and hides the frames.
    expect(canvasHidesFrames.current).toBe(false);
    fireEvent.click(await findByLabelText('lightingOnboarding.selectNone'));
    await waitFor(() => expect(canvasFocusIds.current).toEqual([]));
    expect(canvasHidesFrames.current).toBe(true);
  });
});
