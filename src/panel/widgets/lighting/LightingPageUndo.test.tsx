import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchLayoutPresets, renameLightingDevice, fetchAnimateSettings, fetchLightingDevices, fetchPins, fetchStaticSettings, saveAnimateTemplates, setPins, startAnimate, startStatic, type Pin } from '../../../api/lighting';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';
import { LightingPage } from './LightingPage';
import { clearHistorySessionStoresForTests } from '../../../hooks/historySessionStore';

const topicHandlers = vi.hoisted(() => ({ lighting: [] as (() => void)[] }));
const syncState = vi.hoisted(() => ({ mode: 'animate', rawSync: 'fire', setMode: () => {}, setRawSync: () => {} }));

vi.mock('../../../hooks/useLightingSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useLightingSync')>()),
  useLightingSync: () => ({
    mode: syncState.mode,
    setMode: syncState.setMode,
    rawSync: syncState.rawSync,
    setRawSync: syncState.setRawSync,
    synced: true,
    paused: false,
  }),
}));

vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, enabled: boolean, cb: () => void) => {
    if (topic === 'lighting' && enabled && !topicHandlers.lighting.includes(cb)) {
      topicHandlers.lighting.push(cb);
    }
  },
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

// The selection the page hands the grid is the thing under test, so the stub
// renders it instead of the real cells.
vi.mock('./page/AnimateGrid', () => ({
  AnimateGrid: ({ effect, onSelect, pinnedDevices }: {
    effect: string;
    onSelect?: (key: string) => void;
    pinnedDevices?: ReadonlyMap<string, readonly string[]>;
  }) => (
    <div>
      <div data-testid="grid-effect" onClick={() => onSelect?.('stripes')}>{effect}</div>
      <div data-testid="grid-pins">{[...(pinnedDevices ?? [])].map(([k, v]) => `${k}=${v.join('+')}`).join(';')}</div>
    </div>
  ),
}));
vi.mock('./page/FullscreenShader', () => ({
  FullscreenShader: ({ effect, onPrev }: { effect: string; onPrev: () => void }) => (
    <div data-testid="fullscreen" data-effect={effect}>
      <button type="button" onClick={onPrev}>fs-prev</button>
    </div>
  ),
}));
vi.mock('./page/ModeControls', () => ({
  ModeControls: ({ mode, onSelectionPick, keepMode, onBlockedPick }: { mode: string; onSelectionPick?: () => void; keepMode?: boolean; onBlockedPick?: () => void }) => (
    <div data-testid="mode-controls" data-mode={mode} data-keep-mode={String(!!keepMode)} data-blocked={String(!!onBlockedPick)}>
      {onSelectionPick && <button type="button" onClick={onSelectionPick}>selection-pick</button>}
    </div>
  ),
}));
vi.mock('./page/StaticPickerCanvas', () => ({
  StaticPickerCanvas: ({ onCommit, onPreview, hex, devices, implied, patternEffect }: {
    onCommit: (hex: string) => void;
    onPreview: (hex: string) => void;
    hex: string;
    devices: { id: string; hex: string; pinned?: boolean }[];
    implied?: boolean;
    patternEffect?: string | null;
  }) => (
    <div data-pick data-testid="picker-field">
      <span data-testid="picker-hex">{hex}</span>
      <span data-testid="picker-pattern">{patternEffect ?? ''}</span>
      <span data-testid="picker-marks" data-implied={implied ? '1' : ''}>{devices.map(d => `${d.id}@${d.hex}${d.pinned ? '(pinned)' : ''}`).join(';')}</span>
      <button type="button" onClick={() => onCommit('#00ff00')}>pick-green</button>
      <button type="button" onClick={() => onPreview('#0000ff')}>preview-blue</button>
    </div>
  ),
}));
// The stub exposes what the pins ride on: the pins the rail is handed, the
// source a press pins to, the disabled reason, and the callbacks.
vi.mock('./page/DevicePanel', () => ({
  DevicePanel: ({ pins, pinSource, pinDisabledReason, pinTargetName, onSetPin, onSetSelection, pickTargetIds, pulse, onRenameDevice }: {
    onRenameDevice?: (id: string, name: string) => void;
    pins?: Record<string, Pin>;
    pinSource?: string | null;
    pinDisabledReason?: string;
    pinTargetName?: (pin: Pin) => string;
    onSetPin?: (ids: string[], pinned: boolean) => void;
    onSetSelection: (ids: Set<string>, primary: string | null) => void;
    pickTargetIds?: ReadonlySet<string>;
    pulse?: { ids: ReadonlySet<string>; seq: number };
  }) => (
    <div
      data-testid="rail"
      data-targets={pickTargetIds ? [...pickTargetIds].join(',') : 'none'}
      data-pulse={pulse ? `${[...pulse.ids].join(',')}#${pulse.seq}` : ''}
      data-pin={pins?.a ? JSON.stringify(pins.a) : ''}
      data-pin-name={pins?.a && pinTargetName ? pinTargetName(pins.a) : ''}
      data-source={pinSource ?? ''}
      data-disabled={pinDisabledReason ?? ''}
    >
      <button type="button" onClick={() => onSetPin?.(['a'], !pins?.a)}>toggle</button>
      <button type="button" onClick={() => onRenameDevice?.('a', 'Desk fan')}>rename-a</button>
      <button type="button" onClick={() => onRenameDevice?.('g1', 'New group')}>rename-group</button>
      <button type="button" onClick={() => onRenameDevice?.('dev1', 'New device')}>rename-device</button>
      <button type="button" onClick={() => onSetSelection(new Set(['a']), 'a')}>select-a</button>
      <button type="button" onClick={() => onSetSelection(new Set(['a', 'b']), 'a')}>select-ab</button>
      <button type="button" onClick={() => onSetSelection(new Set(['b', 'a']), 'b')}>select-ba</button>
      <button type="button" onClick={() => onSetSelection(new Set(), null)}>clear-selection</button>
    </div>
  ),
}));
vi.mock('./page/LedMapEditor', () => ({ LedMapEditor: () => null }));
vi.mock('./page/MediaBackdrop', () => ({ MediaBackdrop: () => <div data-testid="media-backdrop" /> }));
vi.mock('./page/MirrorBackdrop', () => ({ MirrorBackdrop: () => <div data-testid="mirror-backdrop" /> }));
vi.mock('./page/RightPaneTabs', () => ({ RightPaneTabs: () => null }));
// A drag is onChange(v) per move and onCommit on release; a typed edit is onChange(v, true) then onCommit.
vi.mock('./page/EffectTab', () => ({
  EffectTab: ({ state, onAnimateChange, onAnimateCommit }: {
    state: { intensity: number } | null;
    onAnimateChange: (patch: { intensity: number }, commit?: boolean) => void;
    onAnimateCommit: () => void;
  }) => (
    <>
      <span data-testid="intensity">{state?.intensity}</span>
      <button type="button" onClick={() => onAnimateChange({ intensity: 0.2 })}>drag-a</button>
      <button type="button" onClick={() => onAnimateChange({ intensity: 0.4 })}>drag-b</button>
      <button type="button" onClick={() => onAnimateCommit()}>release</button>
      <button type="button" onClick={() => { onAnimateChange({ intensity: 0.7 }, true); onAnimateCommit(); }}>type</button>
    </>
  ),
}));
vi.mock('../../../components/common/ViewHeader/ViewHeader', () => ({
  ViewHeader: ({ tabs, activeTab, onTabChange, onTabHover, tabActions }: {
    tabActions?: React.ReactNode;
    tabs?: { key: string }[];
    activeTab?: string;
    onTabChange?: (key: string) => void;
    onTabHover?: (key: string | null) => void;
  }) => (
    <div data-testid="tabs" data-active={activeTab ?? ''}>
      {tabs?.map(tab => (
        <button
          key={tab.key}
          type="button"
          onClick={() => onTabChange?.(tab.key)}
          onMouseEnter={() => onTabHover?.(tab.key)}
          onMouseLeave={() => onTabHover?.(null)}
        >{`tab:${tab.key}`}</button>
      ))}
      {tabActions}
    </div>
  ),
}));
vi.mock('../../../components/views/ServiceRequired', () => ({ ServiceRequired: () => null }));
vi.mock('../../../components/common/DeviceCanvas/DeviceCanvas', () => ({
  DeviceCanvas: ({ shaderEffect, backdrop, foreignFrames }: { shaderEffect?: string | null; backdrop?: React.ReactNode; foreignFrames?: ReadonlyMap<string, string> }) => (
    <div data-testid="preview" data-effect={shaderEffect ?? ''} data-foreign={[...(foreignFrames ?? [])].map(([id, mode]) => `${id}:${mode}`).sort().join(',')}>{backdrop}</div>
  ),
}));

vi.mock('../../../api/lighting', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../api/lighting')>();
  return {
    ...actual,
    fetchCurrentSync: vi.fn(() => Promise.resolve({ sync: syncState.rawSync })),
    fetchAnimateSettings: vi.fn(() => Promise.resolve({ effect: 'fire', states: {}, templates: {} })),
    fetchStaticSettings: vi.fn(() => Promise.resolve({ effect: 'checker', states: {} })),
    fetchAnimateDefaults: vi.fn(() => Promise.resolve(null)),
    cachedAnimateDefaults: vi.fn(() => null),
    fetchMusicReactive: vi.fn(() => Promise.resolve({ enabled: false })),
    fetchScreenEffect: vi.fn(() => Promise.resolve({ hue: 0, colorize: 0, saturation: 1, contrast: 1 })),
    fetchMediaEffect: vi.fn(() => Promise.resolve({ hue: 0, colorize: 0, saturation: 1, contrast: 1 })),
    fetchLightingDevices: vi.fn(() => Promise.resolve({ isInit: true, devices: [{ id: 'a', name: 'Fan A', ledsOn: true, ledCount: 10, canvasX: 0, canvasY: 0, canvasW: 1, canvasH: 1, canvasRotation: 0 }] })),
    fetchLedMap: vi.fn(() => Promise.resolve(null)),
    fetchAvailableMappings: vi.fn(() => Promise.resolve(null)),
    fetchLayoutPresets: vi.fn(() => Promise.resolve(null)),
    deleteLayoutPreset: vi.fn(() => Promise.resolve(null)),
    saveAnimateTemplates: vi.fn(() => Promise.resolve(null)),
    startAnimate: vi.fn(() => Promise.resolve(null)),
    startStatic: vi.fn(() => Promise.resolve(null)),
    startScreenMirror: vi.fn(() => Promise.resolve(null)),
    stopLighting: vi.fn(() => Promise.resolve(null)),
    setMusicReactive: vi.fn(() => Promise.resolve(null)),
    renameLightingDevice: vi.fn(() => Promise.resolve(null)),
    setPins: vi.fn(() => Promise.resolve(true)),
    fetchPins: vi.fn(() => Promise.resolve({})),
  };
});

const serviceState = { cooling: null, lighting: null, panel: null } as never;

const renderPage = (platform = '') => render(
  <UiSettingsProvider>
    <LightingPage serviceOnline serviceState={serviceState} activeProfileId="p1" platform={platform} />
  </UiSettingsProvider>,
);

// An edit or preset pick is a no-op until the animate settings fetch has landed
// and hydrated the effect bundles. Awaits that fetch, then one macrotask turn so
// the hydrate's own promise chain has drained.
const hydrated = async () => {
  await Promise.all(vi.mocked(fetchAnimateSettings).mock.results.map(r => r.value));
  await waitFor(() => new Promise<void>(resolve => setTimeout(resolve, 0)));
};

const device = (id: string, name: string) => ({ id, name, ledsOn: true, ledCount: 10, canvasX: 0, canvasY: 0, canvasW: 1, canvasH: 1, canvasRotation: 0 });
const withDevices = (...ids: string[]) => vi.mocked(fetchLightingDevices).mockImplementation(
  () => Promise.resolve({ isInit: true, devices: ids.map(id => device(id, `Fan ${id.toUpperCase()}`)) }) as never,
);

const lastPinsCall = () => vi.mocked(setPins).mock.calls.at(-1) as unknown as [string[], Pin | null];

// The service keeps what was saved, so a refetch after an edit returns it instead of the defaults.
let savedTemplates: Record<string, unknown> = {};

const undoButton = () => screen.getByRole('button', { name: 'lighting.layoutPresets.undo' });
const redoButton = () => screen.getByRole('button', { name: 'lighting.layoutPresets.redo' });
const lastAnimateIntensity = () => vi.mocked(startAnimate).mock.calls.at(-1)?.[2];

describe('LightingPage undo', () => {
  beforeEach(() => {
    clearHistorySessionStoresForTests();
    localStorage.clear();
    localStorage.setItem('nexus_settings', JSON.stringify({ general: { lightingDashboardMode: 'advanced', coolingDashboardMode: 'advanced' } }));
    localStorage.setItem('nexus.lighting.effectDockCollapsed', 'false');
    syncState.mode = 'animate';
    syncState.rawSync = 'fire';
    vi.mocked(setPins).mockClear();
    vi.mocked(setPins).mockImplementation(() => Promise.resolve(true));
    vi.mocked(fetchPins).mockImplementation(() => Promise.resolve({}));
    vi.mocked(fetchStaticSettings).mockImplementation(() => Promise.resolve({ effect: 'checker', states: {} }));
    withDevices('a');
    vi.mocked(startAnimate).mockClear();
    vi.mocked(startStatic).mockClear();
    vi.mocked(saveAnimateTemplates).mockClear();
    savedTemplates = {};
    vi.mocked(saveAnimateTemplates).mockImplementation(templates => { savedTemplates = templates; return Promise.resolve(templates as never); });
    vi.mocked(fetchAnimateSettings).mockImplementation(() => Promise.resolve({ effect: 'fire', states: {}, templates: savedTemplates }) as never);
    topicHandlers.lighting.length = 0;
  });

  afterEach(() => { vi.mocked(fetchLayoutPresets).mockImplementation(() => Promise.resolve(null)); });

  it('starts with nothing to undo', async () => {
    renderPage();
    await hydrated();
    expect(undoButton()).toBeDisabled();
    expect(redoButton()).toBeDisabled();
  });

  it('a slider drag is one entry, and undo restores the value from before the drag', async () => {
    renderPage();
    await hydrated();
    const before = screen.getByTestId('intensity').textContent;
    fireEvent.click(screen.getByText('drag-a'));
    fireEvent.click(screen.getByText('drag-b'));
    fireEvent.click(screen.getByText('release'));
    expect(screen.getByTestId('intensity').textContent).toBe('0.4');
    await waitFor(() => expect(undoButton()).toBeEnabled());

    fireEvent.click(undoButton());
    await waitFor(() => expect(screen.getByTestId('intensity').textContent).toBe(before));
    await waitFor(() => expect(String(lastAnimateIntensity())).toBe(before));
    await waitFor(() => expect(undoButton()).toBeDisabled());
    expect(redoButton()).toBeEnabled();

    fireEvent.click(redoButton());
    await waitFor(() => expect(screen.getByTestId('intensity').textContent).toBe('0.4'));
    await waitFor(() => expect(lastAnimateIntensity()).toBe(0.4));
  });

  it('a typed edit and a following drag are two entries', async () => {
    renderPage();
    await hydrated();
    const before = screen.getByTestId('intensity').textContent;
    fireEvent.click(screen.getByText('type'));
    fireEvent.click(screen.getByText('drag-a'));
    fireEvent.click(screen.getByText('release'));
    fireEvent.click(undoButton());
    await waitFor(() => expect(screen.getByTestId('intensity').textContent).toBe('0.7'));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    await waitFor(() => expect(screen.getByTestId('intensity').textContent).toBe(before));
  });

  it('a color drag over a selected card is one entry; undo unpins it and redo puts the color back', async () => {
    syncState.mode = 'static';
    syncState.rawSync = 'static';
    renderPage();
    await waitFor(() => expect(screen.getByTestId('grid-effect').textContent).toBe('checker'));
    fireEvent.click(screen.getByText('select-a'));
    fireEvent.click(screen.getByText('preview-blue'));
    fireEvent.click(screen.getByText('preview-blue'));
    fireEvent.click(screen.getByText('pick-green'));
    await waitFor(() => expect(undoButton()).toBeEnabled());

    fireEvent.click(undoButton());
    await waitFor(() => expect(lastPinsCall()).toEqual([['a'], null]));
    await waitFor(() => expect(undoButton()).toBeDisabled());

    fireEvent.click(redoButton());
    await waitFor(() => expect(lastPinsCall()[1]).toMatchObject({ kind: 'static' }));
  });

  it('ends the undo history when the active preset is deleted', async () => {
    vi.mocked(fetchLayoutPresets).mockResolvedValue({ presets: [{ id: 'x', name: 'Desk', layouts: {} }], activeId: 'x' });
    renderPage();
    await waitFor(() => expect(screen.getByTestId('rail').dataset.source).not.toBe(''));
    fireEvent.click(screen.getByText('toggle'));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(await screen.findByText('Desk'));
    fireEvent.click(await screen.findByText('lighting.layoutPresets.delete'));
    fireEvent.click(screen.getByRole('button', { name: 'confirm.ok' }));
    await waitFor(() => expect(undoButton()).toBeDisabled());
  });

  it('a pin press is undoable', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('rail').dataset.source).not.toBe(''));
    fireEvent.click(screen.getByText('toggle'));
    expect(lastPinsCall()).toEqual([['a'], { kind: 'animate', effect: 'fire' }]);
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    await waitFor(() => expect(lastPinsCall()).toEqual([['a'], null]));
  });

  it('a global flat color is undone by restarting the static pattern without it', async () => {
    syncState.mode = 'static';
    syncState.rawSync = 'static';
    renderPage();
    await waitFor(() => expect(screen.getByTestId('grid-effect').textContent).toBe('checker'));
    fireEvent.click(screen.getByText('pick-green'));
    await waitFor(() => expect(vi.mocked(startStatic).mock.calls.at(-1)?.[8]).toBe('#00ff00'));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    await waitFor(() => expect(vi.mocked(startStatic).mock.calls.at(-1)?.[8]).toBeUndefined());
    expect(vi.mocked(startStatic).mock.calls.at(-1)?.[0]).toBe('checker');
  });

  it('Cmd/Ctrl+Z undoes from the keyboard', async () => {
    renderPage();
    await hydrated();
    const before = screen.getByTestId('intensity').textContent;
    fireEvent.click(screen.getByText('type'));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.keyDown(window, { code: 'KeyZ', ctrlKey: true, metaKey: true });
    await waitFor(() => expect(screen.getByTestId('intensity').textContent).toBe(before));
  });

  it('a drag whose control never sees its release is closed by the window, so the next edit records', async () => {
    renderPage();
    await hydrated();
    fireEvent.click(screen.getByText('drag-a'));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.pointerUp(window);
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    } finally { vi.useRealTimers(); }
    fireEvent.click(screen.getByText('drag-b'));
    fireEvent.click(screen.getByText('release'));
    fireEvent.click(undoButton());
    await waitFor(() => expect(screen.getByTestId('intensity').textContent).toBe('0.2'));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    await waitFor(() => expect(screen.getByTestId('intensity').textContent).toBe('1'));
  });

  it('switching profile drops the kept history', async () => {
    const view = render(
      <UiSettingsProvider>
        <LightingPage serviceOnline serviceState={serviceState} activeProfileId="p1" />
      </UiSettingsProvider>,
    );
    await hydrated();
    fireEvent.click(screen.getByText('type'));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    view.rerender(
      <UiSettingsProvider>
        <LightingPage serviceOnline serviceState={serviceState} activeProfileId="p2" />
      </UiSettingsProvider>,
    );
    await waitFor(() => expect(undoButton()).toBeDisabled());
  });

  it('a color undo unpins only the devices that color drag touched, not a pin made elsewhere', async () => {
    syncState.mode = 'static';
    syncState.rawSync = 'static';
    withDevices('a', 'b');
    renderPage();
    await waitFor(() => expect(screen.getByTestId('grid-effect').textContent).toBe('checker'));
    fireEvent.click(screen.getByText('select-a'));
    fireEvent.click(screen.getByText('pick-green'));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    vi.mocked(setPins).mockClear();
    fireEvent.click(undoButton());
    await waitFor(() => expect(setPins).toHaveBeenCalled());
    expect(vi.mocked(setPins).mock.calls.every(c => (c[0] as string[]).join() === 'a')).toBe(true);
  });

  it('a device rename is undone by clearing the custom name it replaced', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('rail')).toBeInTheDocument());
    fireEvent.click(screen.getByText('rename-a'));
    expect(renameLightingDevice).toHaveBeenLastCalledWith('a', 'Desk fan');
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    await waitFor(() => expect(renameLightingDevice).toHaveBeenLastCalledWith('a', ''));
  });

  it('a group rename and a device rename are each undone to the name they replaced, even when a card id equals the device id', async () => {
    vi.mocked(fetchLightingDevices).mockImplementation(() => Promise.resolve({
      isInit: true,
      devices: [
        device('a', 'Fan A'),
        { ...device('b', 'Fan B'), parentDeviceId: 'g1', parentName: 'Old group' },
        { ...device('dev1', 'Strip'), deviceId: 'dev1', deviceName: 'Old device' },
      ],
    }) as never);
    renderPage();
    await waitFor(() => expect(screen.getByTestId('rail')).toBeInTheDocument());
    await waitFor(() => expect(vi.mocked(fetchLightingDevices)).toHaveBeenCalled());
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });

    fireEvent.click(screen.getByText('rename-group'));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    await waitFor(() => expect(renameLightingDevice).toHaveBeenLastCalledWith('g1', 'Old group'));

    fireEvent.click(screen.getByText('rename-device'));
    await waitFor(() => expect(renameLightingDevice).toHaveBeenLastCalledWith('dev1', 'New device'));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    await waitFor(() => expect(renameLightingDevice).toHaveBeenLastCalledWith('dev1', 'Old device'));
  });
});
