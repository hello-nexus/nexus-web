import { useState } from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { Lock, Power } from 'lucide-react';
import { makePresetDeckTarget } from './deckTarget';
import type { DeckPresetFull } from '../../../api/deck';
import type { PanelSurface } from '../../types';
import type { DeckAction, DeckConfig, DeckSlot } from './types';
import styles from './DeckKeyInspector.module.scss';

/** A synthetic preset for makePresetDeckTarget, sized cols x rows (test-only helper). */
function testPreset(deck: DeckConfig, cols: number, rows: number): DeckPresetFull {
  return { id: 'test-preset', name: 'Test', cols, rows, pageCount: deck.pages.length, deck };
}

vi.mock('../common/AppPicker', () => ({ useAppIcon: () => null, AppPicker: () => null }));
vi.mock('../../../api/service', () => ({
  fetchService: vi.fn().mockResolvedValue(null),
  isRelayActive: vi.fn(() => false),
  isDirectActive: vi.fn(() => false),
  pickSystemPath: vi.fn(() => Promise.resolve(null)),
  pingService: vi.fn(() => Promise.resolve(null)),
}));
const displayTargets = vi.hoisted(() => ({
  value: { targets: [] as { deviceId: string; name: string; presets: { id: string; name: string }[] }[], loaded: true },
}));
vi.mock('./displayPresets', () => ({ useDisplayPresetTargets: () => displayTargets.value }));
vi.mock('../../../app/windowActions', () => ({
  isWindowsAppShell: vi.fn(() => false),
  isMacAppShell: vi.fn(() => false),
}));
vi.mock('../../../api/weather', () => ({
  geocodeWeatherLocations: vi.fn(() => Promise.resolve({ results: [] })),
}));

import { fetchService, isDirectActive, isRelayActive, pickSystemPath, pingService } from '../../../api/service';
import { isMacAppShell, isWindowsAppShell } from '../../../app/windowActions';

// A minimal, deterministic sensor fixture: 'quick' and 'cpu' each carry one
// sensor (so both categories stay visible under visibleDeviceKeys' "0
// sensors -> hidden" rule); gpu/memory/motherboard/storage stay empty.
vi.mock('../../../hooks/useSensors', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useSensors')>();
  return {
    ...actual,
    useSensors: () => ({
      summary: [
        { id: 'summary/cpu-usage', name: 'CPU Usage', type: 'Load', value: 10, units: '%', formatted: '10 %', parent: { id: 'summary', name: 'Quick' } },
      ],
      cpu: [
        { id: 'cpu/load/0', name: 'CPU Total', type: 'Load', value: 12, units: '%', formatted: '12 %', parent: { id: 'cpu', name: 'CPU' } },
      ],
      gpu: [], gpuModel: '', gpuComponents: [],
      memory: [], storage: [], storageComponents: {}, storageSensors: [],
      motherboard: [],
      motherboardModel: '', cpuModel: '', gpuModels: [], memoryTotal: '',
    }),
  };
});

import { ActionEditor, DeckKeyInspector, defaultActionFor, defaultNexusAction, pickerKindIcon } from './DeckKeyInspector';
import { ANIMATE_EFFECTS } from '../../../types/lighting';
import { PanelPagesProvider } from '../../engine/PanelPagesContext';

describe('defaultNexusAction - every op is armed the moment it is picked', () => {
  // The executor's nexus branches all guard on their own field, so an op whose
  // second dropdown was never touched used to bind a key that pressed to
  // nothing. Each default here has to carry that field.
  it('lighting effect defaults to Animation on a real effect key', () => {
    expect(defaultNexusAction('rgbEffect')).toEqual({ op: 'rgbEffect', mode: 'animate', effect: ANIMATE_EFFECTS[0].key });
  });
  it('cooling mode defaults to a name FanProfiles canonicalizes, not "Performance"', () => {
    expect(defaultNexusAction('fanProfile')).toEqual({ op: 'fanProfile', profile: 'balanced' });
  });
  it('lighting brightness defaults to full', () => {
    expect(defaultNexusAction('lightingBrightness')).toEqual({ op: 'lightingBrightness', value: 1 });
  });
  it('y70 ops keep their own seeded field', () => {
    expect(defaultNexusAction('y70Power')).toEqual({ op: 'y70Power', on: true });
    expect(defaultNexusAction('y70Brightness')).toEqual({ op: 'y70Brightness', value: 50 });
    expect(defaultNexusAction('y70Rotation')).toEqual({ op: 'y70Rotation', orientation: 'landscape' });
  });
  it('the preset ops seed from the live list instead, so they start bare', () => {
    expect(defaultNexusAction('lightingPreset')).toEqual({ op: 'lightingPreset' });
    expect(defaultNexusAction('coolingPreset')).toEqual({ op: 'coolingPreset' });
  });
});

describe('Nexus picker entries - Lighting / Cooling / Y70 stand alone', () => {
  it('a cooling op highlights the Cooling entry, not one shared "Nexus device" row', async () => {
    renderInspector([{ action: { type: 'nexus', action: { op: 'fanProfile', profile: 'balanced' } } }]);
    expandActionList();
    const cooling = await screen.findByRole('option', { name: /panel.settings.deck.action.cooling/ });
    expect(cooling).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: /panel.settings.deck.action.lighting/ })).toHaveAttribute('aria-selected', 'false');
    // The old single entry is gone.
    expect(screen.queryByRole('option', { name: /panel\.settings\.deck\.action\.nexus(?!App)/ })).not.toBeInTheDocument();
  });

  it('a y70 op highlights the Y70 entry', async () => {
    renderInspector([{ action: { type: 'nexus', action: { op: 'y70Rotation', orientation: 'landscape' } } }]);
    expandActionList();
    expect(await screen.findByRole('option', { name: /panel.settings.deck.action.y70/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('the op dropdown carries only its own group, so Cooling cannot offer a lighting op', async () => {
    renderInspector([{ action: { type: 'nexus', action: { op: 'fanProfile', profile: 'balanced' } } }]);
    fireEvent.click(await screen.findByLabelText('panel.settings.deck.nexusOp'));
    expect(await screen.findByText('panel.settings.deck.nexus.coolingPreset')).toBeInTheDocument();
    expect(screen.queryByText('panel.settings.deck.nexus.rgbEffect')).not.toBeInTheDocument();
  });

  it('picking Cooling seeds a cooling action, not a lighting one', async () => {
    renderInspector([{ action: defaultActionFor('nexus') }]);
    expandActionList();
    fireEvent.click(await screen.findByRole('option', { name: /panel.settings.deck.action.cooling/ }));
    expect(await screen.findByLabelText('panel.settings.deck.coolingMode')).toBeInTheDocument();
    expect(screen.queryByLabelText('panel.settings.deck.lightingMode')).not.toBeInTheDocument();
  });
});

describe('NexusFields - the performance overlay toggle needs a Windows host', () => {
  const appSlots: DeckSlot[] = [{ action: { type: 'nexus', action: { op: 'toggleWindow' } } }];

  async function openOpsOn(platform: string) {
    vi.mocked(pingService).mockResolvedValueOnce({ platform } as Awaited<ReturnType<typeof pingService>>);
    renderInspector(appSlots);
    await waitFor(() => expect(pingService).toHaveBeenCalled());
    await act(async () => {});
    fireEvent.click(await screen.findByLabelText('panel.settings.deck.nexusOp'));
  }

  it('offers it on a physical deck when the service runs on Windows', async () => {
    await openOpsOn('windows');
    expect(await screen.findByText('panel.settings.deck.nexus.perfOverlayToggle')).toBeInTheDocument();
    expect(screen.getByText('panel.settings.deck.nexus.perfOverlayNextPreset')).toBeInTheDocument();
  });

  it('hides it when the service runs on macOS', async () => {
    await openOpsOn('macos');
    expect(screen.queryByText('panel.settings.deck.nexus.perfOverlayToggle')).not.toBeInTheDocument();
    expect(screen.queryByText('panel.settings.deck.nexus.perfOverlayNextPreset')).not.toBeInTheDocument();
  });
});

describe('NexusFields - lighting effect mode', () => {
  it('offers Animation/Media/Mirror and drops the effect picker off Animation', async () => {
    renderInspector([{ action: defaultActionFor('nexus') }]);
    expect(await screen.findByLabelText('panel.settings.deck.lightingMode')).toBeInTheDocument();
    expect(screen.getByLabelText('panel.settings.deck.effect')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('panel.settings.deck.lightingMode'));
    fireEvent.click(await screen.findByText('lighting.mode.screen'));

    await waitFor(() => expect(screen.queryByLabelText('panel.settings.deck.effect')).not.toBeInTheDocument());
  });

  it('falls back to a hint when no presets are saved', async () => {
    renderInspector([{ action: { type: 'nexus', action: { op: 'coolingPreset' } } }]);
    expect(await screen.findByText('panel.settings.deck.noPresets')).toBeInTheDocument();
  });
});

describe('Tryx Panorama source under Device setting', () => {
  const tryxDevice = {
    id: 'tryx', name: 'Tryx Panorama', family: 'tryx',
    fields: [
      { name: 'brightness', type: 'int', value: '60', min: 0, max: 100, unit: 'percent' },
      { name: 'screen', type: 'bool', value: 'true' },
      { name: 'rotation', type: 'enum', value: '0', options: ['0', '90', '180', '270'] },
      { name: 'sleep_when_locked', type: 'bool', value: 'false' },
    ],
  };
  const keebDevice = { id: 'keeb', name: 'Keyboard', family: 'keeb', fields: [{ name: 'effect', type: 'enum', value: 'Wave', options: ['Static', 'Wave'] }] };

  afterEach(() => { vi.mocked(fetchService).mockReset(); vi.mocked(fetchService).mockResolvedValue(null); });

  it('the action picker no longer lists a separate Tryx Panorama entry', async () => {
    renderInspector([{}]);
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.deviceSetting' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /tryx/i })).not.toBeInTheDocument();
  });

  it('a saved tryxSource key opens under Device setting with the detected Tryx and Source selected', async () => {
    vi.mocked(fetchService).mockImplementation(async (path: string) => (path === '/devices/settings' ? { devices: [tryxDevice, keebDevice] } : null));
    expect(defaultNexusAction('tryxSource')).toEqual({ op: 'tryxSource', mode: 'toggle' });
    renderInspector([{ action: { type: 'nexus', action: { op: 'tryxSource', mode: 'toggle' } } }]);
    expect(await screen.findByText('Tryx Panorama')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'panel.settings.deck.deviceSetting.setting' })).toHaveTextContent('panel.settings.deck.tryx.source');
    expandActionList();
    expect(await screen.findByRole('option', { name: /panel.settings.deck.action.deviceSetting/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('a saved tryxSource key still opens and stays editable when no Tryx is detected', async () => {
    vi.mocked(fetchService).mockImplementation(async (path: string) => (path === '/devices/settings' ? { devices: [] } : null));
    const latest: { current?: DeckAction } = {};
    function EditorHarness() {
      const [action, setAction] = useState<DeckAction>({ type: 'nexus', action: { op: 'tryxSource', mode: 'toggle' } });
      return <ActionEditor action={action} onChange={next => { latest.current = next; setAction(next); }} showType={false} allowed={[]} />;
    }
    render(<EditorHarness />);
    expect(await screen.findByText('panel.settings.deck.deviceSetting.missingDevice')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'panel.settings.deck.deviceSetting.setting' })).toHaveTextContent('panel.settings.deck.tryx.source');
    expect(screen.getByRole('button', { name: 'panel.settings.deck.deviceSetting.setting' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.tryx.source' }));
    fireEvent.click(await screen.findByRole('option', { name: 'panel.settings.deck.tryx.gallery' }));
    expect(latest.current).toEqual({ type: 'nexus', action: { op: 'tryxSource', mode: 'gallery', item: undefined } });
  });

  it('a detected Tryx in Device setting offers Source alongside its normal fields, and choosing Source saves a tryxSource op', async () => {
    vi.mocked(fetchService).mockImplementation(async (path: string) => (path === '/devices/settings' ? { devices: [tryxDevice, keebDevice] } : null));
    const latest: { current?: DeckAction } = {};
    function EditorHarness() {
      const [action, setAction] = useState<DeckAction>({ type: 'nexus', action: { op: 'deviceSetting', deviceId: 'tryx', settingId: 'brightness', mode: 'set', value: 60 } });
      return <ActionEditor action={action} onChange={next => { latest.current = next; setAction(next); }} showType={false} allowed={[]} />;
    }
    render(<EditorHarness />);
    fireEvent.click(await screen.findByRole('button', { name: 'panel.settings.deck.deviceSetting.setting' }));
    expect(await screen.findByRole('option', { name: 'screen' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'brightness' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'rotation' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'sleep_when_locked' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.tryx.source' }));
    expect(latest.current).toEqual({ type: 'nexus', action: { op: 'tryxSource', mode: 'toggle' } });
    expect(await screen.findByLabelText('panel.settings.deck.tryx.source')).toBeInTheDocument();
  });

  it('non-Tryx devices do not offer Source in Device setting', async () => {
    vi.mocked(fetchService).mockImplementation(async (path: string) => (path === '/devices/settings' ? { devices: [keebDevice] } : null));
    renderInspector([{ action: { type: 'nexus', action: { op: 'deviceSetting', deviceId: 'keeb', settingId: 'effect', mode: 'set', item: 'Wave' } } }]);
    fireEvent.click(await screen.findByRole('button', { name: 'panel.settings.deck.deviceSetting.setting' }));
    expect(await screen.findByRole('option', { name: 'effect' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.tryx.source' })).not.toBeInTheDocument();
  });

  it('the source key offers the clip picker only for a gallery target', async () => {
    renderInspector([{ action: { type: 'nexus', action: { op: 'tryxSource', mode: 'presets' } } }]);
    expect(await screen.findByLabelText('panel.settings.deck.tryx.source')).toBeInTheDocument();
    expect(screen.queryByLabelText('panel.settings.deck.clip')).not.toBeInTheDocument();
  });

  it('a toggle key offers the preset picker, which is where its preset is chosen', async () => {
    vi.mocked(fetchService).mockImplementation(async (path: string) => (path === '/tryx/presets' ? { presets: [{ id: 'default_01', name: 'One' }, { id: 'default_02', name: 'Two' }] } : null));
    renderInspector([{ action: { type: 'nexus', action: { op: 'tryxSource', mode: 'toggle' } } }]);
    expect(await screen.findByLabelText('panel.settings.deck.preset')).toBeInTheDocument();
    expect(screen.queryByLabelText('panel.settings.deck.clip')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.preset' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Two' }));
    expect(await screen.findByText('Two')).toBeInTheDocument();
  });

  it('the preset picker lists the installed cloud themes with the built-in presets, as the device page does', async () => {
    vi.mocked(fetchService).mockImplementation(async (path: string) => {
      if (path === '/tryx/presets') return { presets: [{ id: 'default_01', name: 'One' }] };
      if (path === '/tryx/cloud/catalog') return { materials: [{ id: 12, name: 'Aurora', installed: true }, { id: 13, name: 'Remote', installed: false }] };
      return null;
    });
    renderInspector([{ action: { type: 'nexus', action: { op: 'tryxSource', mode: 'presets' } } }]);
    fireEvent.click(await screen.findByRole('button', { name: 'panel.settings.deck.preset' }));
    expect(await screen.findByRole('option', { name: 'One' })).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'Aurora' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Remote' })).not.toBeInTheDocument();
  });

  it('a gallery key shows its clip picker with Last used first', async () => {
    renderInspector([{ action: { type: 'nexus', action: { op: 'tryxSource', mode: 'gallery' } } }]);
    expect(await screen.findByLabelText('panel.settings.deck.clip')).toBeInTheDocument();
    expect(screen.getByText('panel.settings.deck.lastUsed')).toBeInTheDocument();
  });
});

describe('phone sessions and the Nexus device entries', () => {
  it('locks Device setting authoring in the picker', () => {
    renderWidgetInspector([{}], { surface: 'phone' });
    expect(screen.queryByRole('option', { name: /tryx/i })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.deviceSetting' })).toBeDisabled();
  });

  it('still lets a saved tryxSource key switch target without showing the dashboard-only preset picker', async () => {
    renderWidgetInspector([{ action: { type: 'nexus', action: { op: 'tryxSource', mode: 'toggle' } } }], { surface: 'phone' });
    expect(await screen.findByLabelText('panel.settings.deck.tryx.source')).toBeInTheDocument();
    expect(screen.queryByLabelText('panel.settings.deck.preset')).not.toBeInTheDocument();
  });
});

describe('NexusFields - device setting', () => {
  const devices = [
    {
      id: 'tryx', name: 'Tryx Panorama', family: 'tryx',
      fields: [
        { name: 'brightness', type: 'int', value: '60', min: 0, max: 100, unit: 'percent' },
        { name: 'screen', type: 'bool', value: 'true' },
        { name: 'rotation', type: 'enum', value: '0', options: ['0', '90', '180', '270'] },
      ],
    },
    { id: 'keeb', name: 'Keyboard', family: 'keeb', fields: [{ name: 'effect', type: 'enum', value: 'Wave', options: ['Static', 'Wave'] }] },
  ];
  const serve = (list: unknown[]) => vi.mocked(fetchService).mockImplementation(async (path: string) => (path === '/devices/settings' ? { devices: list } : null));
  afterEach(() => { vi.mocked(fetchService).mockReset(); vi.mocked(fetchService).mockResolvedValue(null); });

  it('the op starts bare and the Device setting entry sits in the Nexus category', async () => {
    expect(defaultNexusAction('deviceSetting')).toEqual({ op: 'deviceSetting' });
    renderInspector([{ action: { type: 'nexus', action: { op: 'deviceSetting' } } }]);
    expandActionList();
    expect(await screen.findByRole('option', { name: /panel.settings.deck.action.deviceSetting/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('seeds the first detected device and field, armed to flip or write the current value', async () => {
    serve(devices);
    renderInspector([{ action: { type: 'nexus', action: { op: 'deviceSetting' } } }]);
    expect(await screen.findByText('Tryx Panorama')).toBeInTheDocument();
    expect(screen.getByLabelText('panel.settings.deck.deviceSetting.setting')).toBeInTheDocument();
    expect(await screen.findByLabelText('panel.settings.deck.deviceSetting.mode')).toBeInTheDocument();
    // The test translator echoes keys, which reads as missing, so the label falls back to the service name.
    expect(await screen.findByText('brightness')).toBeInTheDocument();
  });

  it('a bool field offers a switch', async () => {
    serve(devices);
    renderInspector([{ action: { type: 'nexus', action: { op: 'deviceSetting', deviceId: 'tryx', settingId: 'screen', mode: 'set', on: true } } }]);
    expect(await screen.findByRole('switch')).toBeInTheDocument();
  });

  it('an enum field in set mode shows its current option', async () => {
    serve(devices);
    renderInspector([{ action: { type: 'nexus', action: { op: 'deviceSetting', deviceId: 'keeb', settingId: 'effect', mode: 'set', item: 'Wave' } } }]);
    expect(await screen.findByText('Wave')).toBeInTheDocument();
  });

  it('shows a short notice when no device has settings', async () => {
    serve([]);
    renderInspector([{ action: { type: 'nexus', action: { op: 'deviceSetting' } } }]);
    expect(await screen.findByText('panel.settings.deck.deviceSetting.noDevices')).toBeInTheDocument();
  });

  it('a stored device that has gone renders as unavailable and is not re-pointed', async () => {
    serve(devices);
    renderInspector([{ action: { type: 'nexus', action: { op: 'deviceSetting', deviceId: 'gone', settingId: 'screen', mode: 'toggle' } } }]);
    expect(await screen.findByText('panel.settings.deck.deviceSetting.missingDevice')).toBeInTheDocument();
  });

  describe('switching mode saves an action the service can run', () => {
    const latest: { current?: DeckAction } = {};
    function EditorHarness({ initial }: { initial: DeckAction }) {
      const [action, setAction] = useState<DeckAction>(initial);
      return <ActionEditor action={action} onChange={next => { latest.current = next; setAction(next); }} showType={false} allowed={[]} />;
    }
    const saved = () => (latest.current as Extract<DeckAction, { type: 'nexus' }>).action;
    const pickMode = async (label: string) => {
      fireEvent.click(await screen.findByRole('button', { name: 'panel.settings.deck.deviceSetting.mode' }));
      fireEvent.click(await screen.findByRole('option', { name: label }));
    };

    it('an int field seeds the step amount and the current value, and a typed zero is never stored', async () => {
      serve(devices);
      render(<EditorHarness initial={{ type: 'nexus', action: { op: 'deviceSetting', deviceId: 'tryx', settingId: 'brightness', mode: 'set', value: 60 } }} />);
      await pickMode('panel.settings.deck.deviceSetting.modeStep');
      expect(saved()).toMatchObject({ mode: 'step', value: 1 });
      expect(saved().on).toBeUndefined();
      const amount = await screen.findByDisplayValue('1');
      fireEvent.change(amount, { target: { value: '0' } });
      expect(saved().value).toBe(1);
      fireEvent.change(amount, { target: { value: '-5' } });
      expect(saved().value).toBe(-5);
      await pickMode('panel.settings.deck.deviceSetting.modeSet');
      expect(saved()).toMatchObject({ mode: 'set', value: 60 });
    });

    it('a bool field seeds the switch from the device when set is chosen', async () => {
      serve(devices);
      render(<EditorHarness initial={{ type: 'nexus', action: { op: 'deviceSetting', deviceId: 'tryx', settingId: 'screen', mode: 'toggle' } }} />);
      await pickMode('panel.settings.deck.deviceSetting.modeSet');
      expect(saved()).toMatchObject({ mode: 'set', on: true });
    });

    it('an enum field seeds the option when set is chosen', async () => {
      serve(devices);
      render(<EditorHarness initial={{ type: 'nexus', action: { op: 'deviceSetting', deviceId: 'keeb', settingId: 'effect', mode: 'step', value: 1 } }} />);
      await pickMode('panel.settings.deck.deviceSetting.modeSet');
      expect(saved()).toMatchObject({ mode: 'set', item: 'Wave' });
      expect(saved().value).toBeUndefined();
    });
  });

  it('a kiosk or phone session shows the desktop-only notice', async () => {
    serve(devices);
    renderWidgetInspector([{ action: { type: 'nexus', action: { op: 'deviceSetting' } } }], { surface: 'phone' });
    expect(await screen.findByText('common.desktopOnly')).toBeInTheDocument();
  });
});

describe('NexusFields - display preset', () => {
  const lcd = { deviceId: 'rec-2', name: 'Lian Li Wireless LCD #2', presets: [{ id: 'pa', name: 'frieren' }, { id: 'pb', name: 'night' }] };
  const other = { deviceId: 'rec-3', name: 'Xeneon Edge', presets: [{ id: 'pc', name: 'work' }] };
  afterEach(() => { displayTargets.value = { targets: [], loaded: true }; });

  it('the display op starts bare and the Display entry sits in the Nexus category', async () => {
    expect(defaultNexusAction('displayPreset')).toEqual({ op: 'displayPreset' });
    renderInspector([{ action: { type: 'nexus', action: { op: 'displayPreset' } } }]);
    expandActionList();
    expect(await screen.findByRole('option', { name: /panel.settings.deck.action.display/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('picking Display seeds the first display and its first preset', async () => {
    displayTargets.value = { targets: [lcd, other], loaded: true };
    renderInspector([{ action: { type: 'nexus', action: { op: 'displayPreset' } } }]);
    expect(await screen.findByLabelText('panel.settings.deck.display')).toBeInTheDocument();
    expect(screen.getByLabelText('panel.settings.deck.preset')).toBeInTheDocument();
    expect(screen.getByText('Lian Li Wireless LCD #2')).toBeInTheDocument();
    expect(screen.getByText('frieren')).toBeInTheDocument();
  });

  it('shows the hint when no display has presets', async () => {
    renderInspector([{ action: { type: 'nexus', action: { op: 'displayPreset' } } }]);
    expect(await screen.findByText('panel.settings.deck.noDisplayPresets')).toBeInTheDocument();
  });

  it('a deleted preset renders as unavailable and is not silently re-pointed', async () => {
    displayTargets.value = { targets: [lcd], loaded: true };
    renderInspector([{ action: { type: 'nexus', action: { op: 'displayPreset', deviceId: 'rec-2', presetId: 'gone' } } }]);
    expect(await screen.findByText('panel.settings.deck.missingPreset')).toBeInTheDocument();
    expect(screen.getByText('Lian Li Wireless LCD #2')).toBeInTheDocument();
  });

  it('a removed display renders as unavailable', async () => {
    displayTargets.value = { targets: [other], loaded: true };
    renderInspector([{ action: { type: 'nexus', action: { op: 'displayPreset', deviceId: 'rec-2', presetId: 'pa' } } }]);
    expect(await screen.findByText('panel.settings.deck.missingDisplay')).toBeInTheDocument();
    expect(screen.getByLabelText('panel.settings.deck.preset')).toBeDisabled();
  });

  it('a display with no presets reads as no presets, not unavailable', async () => {
    displayTargets.value = { targets: [{ deviceId: 'rec-2', name: 'Lian Li Wireless LCD #2', presets: [] }], loaded: true };
    renderInspector([{ action: { type: 'nexus', action: { op: 'displayPreset', deviceId: 'rec-2', presetId: 'gone' } } }]);
    expect(await screen.findByText('panel.settings.deck.noPresets')).toBeInTheDocument();
    expect(screen.queryByText('panel.settings.deck.missingDisplay')).not.toBeInTheDocument();
    expect(screen.queryByText('panel.settings.deck.missingPreset')).not.toBeInTheDocument();
  });

  it('a kiosk or phone session shows the desktop-only notice instead of the empty-list hint', async () => {
    for (const surface of ['phone', 'y70'] as const) {
      const { unmount } = renderWidgetInspector([{ action: { type: 'nexus', action: { op: 'displayPreset' } } }], { surface });
      expect(await screen.findByText('common.desktopOnly')).toBeInTheDocument();
      expect(screen.queryByText('panel.settings.deck.noDisplayPresets')).not.toBeInTheDocument();
      unmount();
    }
  });

  it('is nestable inside a sequence step', () => {
    renderInspector();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.sequence' }));
    fireEvent.click(screen.getByText('panel.settings.deck.sequence.addStep'));
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.actionType' }));
    const options = screen.getAllByRole('option', { name: 'panel.settings.deck.action.display' });
    expect(options.some(o => o.tagName === 'LI')).toBe(true);
  });
});

describe('defaultActionFor - new Stream Deck action kinds', () => {
  it('deckBrightness defaults to op set at 50%', () => {
    expect(defaultActionFor('deckBrightness')).toEqual({ type: 'deckBrightness', op: 'set', value: 50 });
  });
  it('deckSleep has no params', () => {
    expect(defaultActionFor('deckSleep')).toEqual({ type: 'deckSleep' });
  });
  it('hotkeySwitch defaults to two empty hotkey slots', () => {
    expect(defaultActionFor('hotkeySwitch')).toEqual({ type: 'hotkeySwitch', keysA: '', keysB: '' });
  });
});

/**
 * DeckKeyInspector is a controlled view over `target.config` - it has no
 * internal slot state, so a bare `vi.fn()` updateSlot mock never reflects
 * back into a re-render. This harness uses the real makePresetDeckTarget
 * (the same factory StreamDeckDevicePage uses) over a useState-backed config
 * so picker interactions round-trip exactly like production.
 */
function Harness({ initialSlots, surface, desktopEditor, part, onDeleteSlot }: {
  initialSlots: DeckSlot[]; surface?: PanelSurface; desktopEditor?: boolean; part?: 'all' | 'picker' | 'editor'; onDeleteSlot?: () => void;
}) {
  const [config, setConfig] = useState<DeckConfig>({ pages: [{ slots: initialSlots }] });
  const target = makePresetDeckTarget(testPreset(config, initialSlots.length, 1), { cols: initialSlots.length, rows: 1 }, 'physical', setConfig);
  return (
    <DeckKeyInspector
      target={target}
      page={0}
      folderPath={[]}
      onFolderPathChange={() => {}}
      selectedSlot={0}
      onSelectedSlotChange={() => {}}
      surface={surface}
      desktopEditor={desktopEditor}
      part={part}
      onDeleteSlot={onDeleteSlot}
    />
  );
}

function renderInspector(slots: DeckSlot[] = [{}]) {
  return render(<Harness initialSlots={slots} />);
}

/** Same round-tripping contract as Harness, but over a touch-widget target (the
 * one editing surface with no physical Stream Deck to actually apply
 * deckBrightness/deckSleep). */
function WidgetHarness({ initialSlots, surface, desktopEditor }: {
  initialSlots: DeckSlot[]; surface?: PanelSurface; desktopEditor?: boolean;
}) {
  const [config, setConfig] = useState<DeckConfig>({ pages: [{ slots: initialSlots }] });
  const target = makePresetDeckTarget(testPreset(config, 2, 2), { cols: 2, rows: 2 }, 'widget', setConfig);
  return (
    <DeckKeyInspector
      target={target}
      page={0}
      folderPath={[]}
      onFolderPathChange={() => {}}
      selectedSlot={0}
      onSelectedSlotChange={() => {}}
      surface={surface}
      desktopEditor={desktopEditor}
    />
  );
}

function renderWidgetInspector(slots: DeckSlot[] = [{}], opts: { surface?: PanelSurface; desktopEditor?: boolean } = {}) {
  return render(<WidgetHarness initialSlots={slots} surface={opts.surface} desktopEditor={opts.desktopEditor} />);
}

/** Reopens the folded action list of a bound key (stacked layout). */
function expandActionList() {
  fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.changeAction' }));
}

function isBefore(a: Element, b: Element): boolean {
  return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe('DeckKeyInspector section order', () => {
  it('renders Action, Icon, Title top to bottom', () => {
    // Icon + Title only appear once the slot has an action assigned.
    renderInspector([{ action: { type: 'hotkey', keys: '' } }]);
    const action = screen.getByText('panel.settings.deck.actionType');
    const icon = screen.getByText('panel.settings.icon');
    const iconColor = screen.getByText('panel.settings.deck.color'); // "Icon Color", folded into the Icon box
    const title = screen.getByText('panel.settings.deck.titleStyle.section');
    expect(isBefore(action, icon)).toBe(true);
    expect(isBefore(icon, iconColor)).toBe(true);
    expect(isBefore(iconColor, title)).toBe(true);
  });
});

describe('DeckKeyInspector - synthesized page-nav key (auto)', () => {
  it('shows a read-only hint instead of the action/icon/title editor', () => {
    const target = {
      kind: 'physical' as const, cols: 2, rows: 2, keyCount: 4,
      config: { pages: [{ slots: [{ action: { type: 'page' as const, op: 'next' as const }, auto: true }] }] },
      updateSlot: vi.fn(), swapPanelPage: vi.fn(), swapSlots: vi.fn(), addPage: vi.fn(), removePage: vi.fn(), removePageKeyCount: vi.fn(), setTitleDefault: vi.fn(),
      authoredPageCount: 1,
    };
    render(
      <DeckKeyInspector
        target={target}
        page={0}
        folderPath={[]}
        onFolderPathChange={() => {}}
        selectedSlot={0}
        onSelectedSlotChange={() => {}}
      />,
    );
    expect(screen.getByText('panel.settings.deck.autoKeyHint')).toBeInTheDocument();
    expect(screen.queryByText('panel.settings.deck.actionType')).toBeNull();
    expect(screen.queryByText('panel.settings.icon')).toBeNull();
  });
});

describe('DeckKeyInspector action picker - collapsible category list', () => {
  it('starts with the current kind\'s category expanded and highlights the active kind', () => {
    renderInspector([{ action: { type: 'hotkey', keys: '' } }]);
    expandActionList();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.launchApp' })).toHaveAttribute('aria-selected', 'false');
  });

  it('shows every category expanded by default', () => {
    renderInspector([{ action: { type: 'hotkey', keys: '' } }]);
    expandActionList();
    // Every category starts expanded, so a Stream Deck category action is
    // present without first clicking its header.
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.deckBrightness' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.deckSleep' })).toBeInTheDocument();
  });

  it('clicking a kind entry selects that action and updates the highlight', () => {
    renderInspector();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' }));

    expect(screen.getByText('panel.settings.deck.hotkey')).toBeInTheDocument();
    expandActionList();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' })).toHaveAttribute('aria-selected', 'true');
  });

  it('folds to the bound kind once a key has an action, and Change reopens the list', () => {
    renderInspector();
    // Unbound: the full list, no fold.
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.changeAction' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' }));

    // Bound: the list is gone, the summary row names the kind, the fields show.
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.action.launchApp' })).toBeNull();
    expect(screen.getByRole('button', { name: 'panel.settings.deck.changeAction' })).toBeInTheDocument();
    expect(screen.getByText('panel.settings.deck.hotkey')).toBeInTheDocument();

    expandActionList();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.launchApp' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.changeAction' })).toBeNull();
    // Either the list or the fields, never both.
    expect(screen.queryByText('panel.settings.deck.hotkey')).toBeNull();
    expect(screen.queryByText('panel.settings.icon')).toBeNull();

    // Picking another kind folds it again.
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.text' }));
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.action.launchApp' })).toBeNull();
    expect(screen.getByRole('button', { name: 'panel.settings.deck.changeAction' })).toBeInTheDocument();
    expect(screen.getByText('panel.settings.icon')).toBeInTheDocument();
  });

  it('the close button folds a reopened list without changing the action', () => {
    renderInspector([{ action: { type: 'text', text: 'hello' } }]);
    // Folded: no close button to show.
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.closeActionList' })).toBeNull();

    expandActionList();
    expect(screen.queryByDisplayValue('hello')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.closeActionList' }));

    expect(screen.queryByRole('option', { name: 'panel.settings.deck.action.launchApp' })).toBeNull();
    expect(screen.getByDisplayValue('hello')).toBeInTheDocument();
  });

  it('a reopened list does not survive a trip to another key and back', () => {
    function SwitchingHarness() {
      const [config, setConfig] = useState<DeckConfig>({ pages: [{ slots: [{ action: { type: 'text', text: 'one' } }, { action: { type: 'text', text: 'two' } }] }] });
      const [selected, setSelected] = useState(0);
      const target = makePresetDeckTarget(testPreset(config, 2, 1), { cols: 2, rows: 1 }, 'physical', setConfig);
      return (
        <>
          <button type="button" onClick={() => setSelected(s => 1 - s)}>switch</button>
          <DeckKeyInspector target={target} page={0} folderPath={[]} onFolderPathChange={() => {}} selectedSlot={selected} onSelectedSlotChange={setSelected} />
        </>
      );
    }
    render(<SwitchingHarness />);
    expandActionList();
    expect(screen.queryByDisplayValue('one')).toBeNull();

    fireEvent.click(screen.getByText('switch'));
    expect(screen.getByDisplayValue('two')).toBeInTheDocument();
    fireEvent.click(screen.getByText('switch'));
    expect(screen.getByDisplayValue('one')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.action.launchApp' })).toBeNull();
  });

  it('an unbound key\'s list has no close button - there is nothing to fold back to', () => {
    renderInspector();
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.closeActionList' })).toBeNull();
  });

  it('re-picking the bound kind only folds the list, keeping the configured action', () => {
    renderInspector([{ action: { type: 'text', text: 'hello' } }]);
    expandActionList();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.text' }));

    expect(screen.getByRole('button', { name: 'panel.settings.deck.changeAction' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('hello')).toBeInTheDocument();
  });

  it('never folds the device page\'s dedicated picker column', () => {
    render(<Harness initialSlots={[{ action: { type: 'hotkey', keys: '' } }]} part="picker" />);
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.changeAction' })).toBeNull();
  });

  it('shows the generic Power icon for the power picker row, not its lock sub-op default', () => {
    expect(pickerKindIcon('power')).toBe(Power);
    expect(pickerKindIcon('power')).not.toBe(Lock);
  });

  it('offers a Stream Deck category containing Deck Brightness and Deck Sleep on a physical target', () => {
    renderInspector();
    expect(screen.getByRole('button', { name: 'panel.settings.deck.category.streamdeck' })).toBeInTheDocument();
  });

  it('deckBrightness shows a value slider for op "set" and swaps to a step field for "up"/"down"', () => {
    renderInspector([{ action: { type: 'deckBrightness', op: 'set', value: 50 } }]);
    expect(screen.getByRole('slider', { name: 'panel.settings.deck.value' })).toBeInTheDocument();
    expect(screen.queryByText('panel.settings.deck.step')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.deckBrightnessOp' }));
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.deckBrightness.up' }));

    expect(screen.getByText('panel.settings.deck.step')).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'panel.settings.deck.value' })).toBeNull();
  });

  it('deckSleep renders only a description line, no params', () => {
    renderInspector([{ action: { type: 'deckSleep' } }]);
    expect(screen.getByText('panel.settings.deck.deckSleepDescription')).toBeInTheDocument();
  });

  it('offers Hotkey Switch in the System category with two independently capturable hotkey inputs', () => {
    renderInspector([{ action: { type: 'hotkeySwitch', keysA: '', keysB: '' } }]);

    expect(screen.getByText('panel.settings.deck.hotkeySwitch.firstPress')).toBeInTheDocument();
    expect(screen.getByText('panel.settings.deck.hotkeySwitch.secondPress')).toBeInTheDocument();
    const captureButtons = screen.getAllByText('panel.settings.deck.hotkeySet');
    expect(captureButtons).toHaveLength(2);

    fireEvent.click(captureButtons[0]);
    fireEvent.keyDown(captureButtons[0], { code: 'KeyM', ctrlKey: true });
    expect(screen.getByText('ctrl+m')).toBeInTheDocument();
    // Second slot is untouched.
    expect(screen.getByText('panel.settings.deck.hotkeySet')).toBeInTheDocument();
  });

  it('lists Hotkey Switch inside the System category (open by default for a launchApp slot)', () => {
    renderInspector();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkeySwitch' })).toBeInTheDocument();
  });
});

describe('DeckKeyInspector - text action', () => {
  it('renders only the text field, no paste toggle', () => {
    const { container } = renderInspector([{ action: { type: 'text', text: 'hello' } }]);
    expect(screen.getByText('panel.settings.deck.text')).toBeInTheDocument();
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe('hello');
    expect(screen.queryByText('panel.settings.deck.paste')).toBeNull();
  });

  it('updating the text field persists the new value', () => {
    const { container } = renderInspector([{ action: { type: 'text', text: '' } }]);
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'typed' } });
    expect(textarea.value).toBe('typed');
  });
});

describe('DeckKeyInspector - deckBrightness/deckSleep are physical-deck-only', () => {
  it('hides the Stream Deck category entirely on a touch-widget target', () => {
    renderWidgetInspector();

    expect(screen.queryByRole('button', { name: 'panel.settings.deck.category.streamdeck' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.action.deckBrightness' })).toBeNull();
    // Every other category is still offered - only the physical-only one is gone.
    expect(screen.getByRole('button', { name: 'panel.settings.deck.category.system' })).toBeInTheDocument();
  });

  it('omits deckBrightness/deckSleep from a nested sequence step on a widget target', () => {
    renderWidgetInspector();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.sequence' }));

    fireEvent.click(screen.getByText('panel.settings.deck.sequence.addStep'));
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.actionType' }));

    expect(screen.queryByRole('option', { name: 'panel.settings.deck.action.deckBrightness' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.action.deckSleep' })).toBeNull();
    // hotkeySwitch works everywhere (best-effort on the widget), so the step's
    // own Select popup (an <li>, unlike the top-level category list's <button>
    // entries) still offers it.
    const hotkeySwitchOptions = screen.getAllByRole('option', { name: 'panel.settings.deck.action.hotkeySwitch' });
    expect(hotkeySwitchOptions.some(o => o.tagName === 'LI')).toBe(true);
  });

  it('still offers the Stream Deck category on a physical target', () => {
    renderInspector();
    expect(screen.getByRole('button', { name: 'panel.settings.deck.category.streamdeck' })).toBeInTheDocument();
  });
});

describe('DeckKeyInspector title style section', () => {
  it('defaults to Show title off, hiding the text field and the rest of the title style controls', () => {
    renderInspector([{ action: { type: 'hotkey', keys: '' }, label: 'Hi' }]);
    expect(screen.getByRole('switch', { name: 'panel.settings.deck.titleStyle.show' })).not.toBeChecked();
    expect(screen.queryByPlaceholderText('panel.settings.deck.labelPlaceholder')).toBeNull();
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.titleStyle.bold' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'panel.settings.deck.titleStyle.alignTop' })).toBeNull();
  });

  it('turning Show title on reveals the text field and the title style controls', () => {
    renderInspector([{ action: { type: 'hotkey', keys: '' }, label: 'Hi' }]);
    fireEvent.click(screen.getByRole('switch', { name: 'panel.settings.deck.titleStyle.show' }));

    expect(screen.getByRole('switch', { name: 'panel.settings.deck.titleStyle.show' })).toBeChecked();
    expect(screen.getByPlaceholderText('panel.settings.deck.labelPlaceholder')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'panel.settings.deck.titleStyle.bold' })).not.toBeDisabled();
    expect(screen.getByRole('radio', { name: 'panel.settings.deck.titleStyle.alignTop' })).not.toBeDisabled();
  });

  it('picking Bold toggles it active', () => {
    renderInspector([{ action: { type: 'hotkey', keys: '' }, label: 'Hi', title: { show: true } }]);
    const bold = screen.getByRole('button', { name: 'panel.settings.deck.titleStyle.bold' });
    expect(bold).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(bold);
    expect(screen.getByRole('button', { name: 'panel.settings.deck.titleStyle.bold' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('picking an alignment marks it active', () => {
    renderInspector([{ action: { type: 'hotkey', keys: '' }, label: 'Hi', title: { show: true } }]);
    // Middle is the default.
    expect(screen.getByRole('radio', { name: 'panel.settings.deck.titleStyle.alignMiddle' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'panel.settings.deck.titleStyle.alignTop' }));
    expect(screen.getByRole('radio', { name: 'panel.settings.deck.titleStyle.alignTop' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'panel.settings.deck.titleStyle.alignMiddle' })).toHaveAttribute('aria-checked', 'false');
  });

  it('renders an Auto swatch for both the key color and the title text color', () => {
    // Show title on: off hides the title text colour row along with the rest.
    renderInspector([{ action: { type: 'hotkey', keys: '' }, label: 'Hi', title: { show: true } }]);
    // One "Auto" swatch for the key's background color (existing section) and
    // one for the title's text color (new section) - both default-selected.
    expect(screen.getAllByText('panel.settings.deck.colorAuto')).toHaveLength(2);
  });
});

const MONITORING_ACTION = {
  type: 'monitoring' as const, category: 'cpu' as const, sensor: 'cpu/load/0', style: 'line' as const, showName: true, press: 'none' as const,
};

describe('DeckKeyInspector - monitoring action', () => {
  it('offers Monitoring inside the Nexus category on both physical and widget targets', () => {
    renderInspector();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.monitoring' })).toBeInTheDocument();
    renderWidgetInspector();
    expect(screen.getAllByRole('option', { name: 'panel.settings.deck.action.monitoring' }).length).toBeGreaterThan(0);
  });

  it('picking Monitoring assigns the default action seeded with Quick CPU usage', async () => {
    renderInspector();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.monitoring' }));

    // The action box title AND the still-visible picker entry both show this
    // text (the picker highlights the now-active kind), so both match.
    expect(screen.getAllByText('panel.settings.deck.action.monitoring').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'panel.settings.deck.monitoringStyle.line' })).toHaveAttribute('aria-pressed', 'true');

    // defaultActionFor seeds category 'quick' with the summary/cpu-usage id.
    expect(await screen.findByText('CPU Usage')).toBeInTheDocument();
  });

  it('switching category resets the sensor to the first option of the new category', async () => {
    renderInspector([{ action: MONITORING_ACTION }]);
    expect(await screen.findByText('Total (Load)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'monitoring.settings.device' }));
    fireEvent.click(screen.getByRole('option', { name: 'monitoring.settings.category.quick' }));

    expect(await screen.findByText('CPU Usage')).toBeInTheDocument();
    expect(screen.queryByText('Total (Load)')).toBeNull();
  });

  it('changing the on-press action persists the new value', () => {
    renderInspector([{ action: MONITORING_ACTION }]);
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.monitoringPressOp' }));
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.monitoringPress.taskManager' }));

    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.monitoringPressOp' }));
    expect(screen.getByRole('option', { name: 'panel.settings.deck.monitoringPress.taskManager' })).toHaveAttribute('aria-selected', 'true');
  });

  it('hides the generic Icon picker and the Show-title/align/underline controls, showing a Background swatch instead', () => {
    renderInspector([{ action: MONITORING_ACTION }]);
    expect(screen.queryByText('panel.settings.icon')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'panel.settings.deck.titleStyle.show' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'panel.settings.deck.titleStyle.alignTop' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.titleStyle.underline' })).toBeNull();
    expect(screen.getByText('panel.settings.deck.monitoringBackground')).toBeInTheDocument();
  });

  it('hides the generic per-key label text field - the Sensor section\'s Label chips own the name now', () => {
    renderInspector([{ action: MONITORING_ACTION }]);
    expect(screen.queryByRole('textbox', { name: 'panel.settings.deck.label' })).toBeNull();
  });

  it('carries a separate accent-color swatch row from the background and name-color swatches', () => {
    renderInspector([{ action: MONITORING_ACTION }]);
    // Three independent color swatch rows, each defaulting to Auto: the tile
    // background (slot.color), the graph/arc accent (action.color, now inside
    // the Design section), and the name's text color (slot.title.color, via
    // the reused TitleFields).
    expect(screen.getAllByText('panel.settings.deck.colorAuto')).toHaveLength(3);
  });

  describe('Design section', () => {
    it('renders exactly the four wire-contract styles (no legacy radial) and writes the chosen one', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      for (const style of ['line', 'segments', 'backdrop', 'number']) {
        expect(screen.getByRole('button', { name: `panel.settings.deck.monitoringStyle.${style}` })).toBeInTheDocument();
      }
      expect(screen.queryByRole('button', { name: 'panel.settings.deck.monitoringStyle.radial' })).toBeNull();

      expect(screen.getByRole('button', { name: 'panel.settings.deck.monitoringStyle.line' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.monitoringStyle.backdrop' }));
      expect(screen.getByRole('button', { name: 'panel.settings.deck.monitoringStyle.backdrop' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: 'panel.settings.deck.monitoringStyle.line' })).toHaveAttribute('aria-pressed', 'false');
    });
  });

  describe('Range section (Adaptive/Fixed)', () => {
    it('is hidden for the number style (a plain value has no domain)', () => {
      renderInspector([{ action: { ...MONITORING_ACTION, style: 'number' as const } }]);
      expect(screen.queryByText('monitoring.settings.range')).toBeNull();
    });

    it('defaults to Adaptive, with no min/max fields', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      expect(screen.getByRole('button', { name: 'monitoring.settings.scaleAdaptive' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByRole('spinbutton', { name: 'monitoring.settings.rangeMin' })).toBeNull();
    });

    it('selecting Fixed reveals min/max fields seeded 0 and the sensor default ceiling, and writes scale', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      fireEvent.click(screen.getByRole('button', { name: 'monitoring.settings.scaleFixed' }));

      expect(screen.getByRole('button', { name: 'monitoring.settings.scaleFixed' })).toHaveAttribute('aria-pressed', 'true');
      const minInput = screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMin' }) as HTMLInputElement;
      const maxInput = screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMax' }) as HTMLInputElement;
      expect(minInput.value).toBe('0');
      expect(maxInput.value).toBe('100');
    });

    it('commits min and max on blur', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      fireEvent.click(screen.getByRole('button', { name: 'monitoring.settings.scaleFixed' }));

      const minInput = screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMin' });
      fireEvent.change(minInput, { target: { value: '20' } });
      fireEvent.blur(minInput);
      const maxInput = screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMax' });
      fireEvent.change(maxInput, { target: { value: '90' } });
      fireEvent.blur(maxInput);

      expect(screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMin' })).toHaveValue(20);
      expect(screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMax' })).toHaveValue(90);
    });

    it('flags both fields invalid when the typed range is inverted', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      fireEvent.click(screen.getByRole('button', { name: 'monitoring.settings.scaleFixed' }));

      const minInput = screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMin' });
      fireEvent.change(minInput, { target: { value: '150' } });
      fireEvent.blur(minInput);

      expect(screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMin' })).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMax' })).toHaveAttribute('aria-invalid', 'true');
    });

    it('is hidden on a touch surface with no keyboard and no desktopEditor override; the Adaptive/Fixed chips stay', () => {
      render(<Harness initialSlots={[{ action: MONITORING_ACTION }]} surface="y70" />);
      fireEvent.click(screen.getByRole('button', { name: 'monitoring.settings.scaleFixed' }));

      expect(screen.getByRole('button', { name: 'monitoring.settings.scaleFixed' })).toBeInTheDocument();
      expect(screen.queryByRole('spinbutton', { name: 'monitoring.settings.rangeMin' })).toBeNull();
    });

    it('switching category or sensor clears a stored Fixed range (scoped to the sensor it was set on)', async () => {
      renderInspector([{ action: { ...MONITORING_ACTION, scale: 'fixed' as const, min: 20, max: 80 } }]);
      expect(await screen.findByText('Total (Load)')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'monitoring.settings.device' }));
      fireEvent.click(screen.getByRole('option', { name: 'monitoring.settings.category.quick' }));

      await screen.findByText('CPU Usage');
      const minInput = screen.getByRole('spinbutton', { name: 'monitoring.settings.rangeMin' }) as HTMLInputElement;
      expect(minInput.value).toBe('0');
    });
  });

  describe('Sensor Label chips (Auto / Hide / Custom)', () => {
    const chip = (name: string) => screen.getByRole('radio', { name });
    const AUTO = 'monitoring.settings.labelAuto';
    const HIDE = 'monitoring.settings.labelHide';
    const CUSTOM = 'monitoring.settings.labelCustom';
    const RESET = 'monitoring.settings.resetLabel';
    const FIELD = 'monitoring.settings.customLabel';

    it('defaults to Auto for a legacy action carrying none of the v3 fields', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      expect(chip(AUTO)).toHaveAttribute('aria-checked', 'true');
      expect(chip(HIDE)).toHaveAttribute('aria-checked', 'false');
      expect(screen.queryByRole('textbox', { name: FIELD })).toBeNull();
    });

    it('Hide writes showName false and leaves labelText untouched', () => {
      renderInspector([{ action: { ...MONITORING_ACTION, showName: true, labelText: 'Kept' } }]);
      expect(chip(CUSTOM)).toHaveAttribute('aria-checked', 'true');

      fireEvent.click(chip(HIDE));
      expect(chip(HIDE)).toHaveAttribute('aria-checked', 'true');
      expect(screen.queryByRole('textbox', { name: FIELD })).toBeNull();

      // Custom right after Hide restores the preserved text - Hide never
      // cleared labelText, only flipped showName.
      fireEvent.click(chip(CUSTOM));
      expect(screen.getByRole('textbox', { name: FIELD })).toHaveValue('Kept');
    });

    it('Custom with no prior text seeds the field with the derived sensor name and writes showName true', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      fireEvent.click(chip(CUSTOM));
      expect(screen.getByRole('textbox', { name: FIELD })).toHaveValue('CPU Total');
      expect(screen.getByRole('button', { name: RESET })).toBeInTheDocument();
    });

    it('typing updates labelText live and the tile name follows', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      fireEvent.click(chip(CUSTOM));
      fireEvent.input(screen.getByRole('textbox', { name: FIELD }), { target: { value: 'Hot' } });
      expect(screen.getByRole('textbox', { name: FIELD })).toHaveValue('Hot');
    });

    it('Auto clears labelText entirely (the contract discriminant, not just an inactive mode)', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      fireEvent.click(chip(CUSTOM));
      fireEvent.input(screen.getByRole('textbox', { name: FIELD }), { target: { value: 'Hot' } });

      fireEvent.click(chip(AUTO));
      expect(chip(AUTO)).toHaveAttribute('aria-checked', 'true');
      expect(screen.queryByRole('textbox', { name: FIELD })).toBeNull();

      // Re-entering Custom re-seeds from the derived name - Auto cleared the
      // typed text (unlike the monitoring widget's own mode, which keeps a
      // separate mode key and never clears the override).
      fireEvent.click(chip(CUSTOM));
      expect(screen.getByRole('textbox', { name: FIELD })).toHaveValue('CPU Total');
    });

    it('Reset refills the field with the derived sensor name and stays in Custom', () => {
      renderInspector([{ action: MONITORING_ACTION }]);
      fireEvent.click(chip(CUSTOM));
      fireEvent.input(screen.getByRole('textbox', { name: FIELD }), { target: { value: 'Hot' } });

      fireEvent.click(screen.getByRole('button', { name: RESET }));
      expect(chip(CUSTOM)).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('textbox', { name: FIELD })).toHaveValue('CPU Total');
    });

    it('on a keyboard-less kiosk, chips work but Custom shows a badge instead of the field', () => {
      render(<Harness initialSlots={[{ action: MONITORING_ACTION }]} surface="y70" />);
      fireEvent.click(chip(CUSTOM));
      expect(screen.queryByRole('textbox', { name: FIELD })).toBeNull();
      expect(screen.getByText('common.desktopOnly')).toBeInTheDocument();
    });
  });
});

describe('DeckKeyInspector - weather action', () => {
  it('offers Weather inside the Nexus category', () => {
    renderInspector();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.weather' })).toBeInTheDocument();
  });

  it('picking Weather assigns the default action (auto units, no location)', () => {
    expect(defaultActionFor('weather')).toEqual({ type: 'weather', units: 'auto' });

    renderInspector();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.weather' }));

    fireEvent.click(screen.getByRole('button', { name: 'panel.widget.weather.settings.temperature' }));
    expect(screen.getByRole('option', { name: 'panel.widget.weather.settings.auto' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('panel.widget.weather.settings.currentLocation')).toBeNull();
  });

  it('hides the generic Icon picker, showing a Background swatch instead', () => {
    renderInspector([{ action: { type: 'weather', units: 'auto' } }]);
    expect(screen.queryByText('panel.settings.icon')).toBeNull();
    expect(screen.getByText('panel.settings.deck.monitoringBackground')).toBeInTheDocument();
  });

  it('hides Show-title/align/underline title controls, matching the monitoring tile treatment', () => {
    renderInspector([{ action: { type: 'weather', units: 'auto' } }]);
    expect(screen.queryByRole('switch', { name: 'panel.settings.deck.titleStyle.show' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'panel.settings.deck.titleStyle.alignTop' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.titleStyle.underline' })).toBeNull();
    // Bold/size/font/color stay - the tile applies them to the city text.
    expect(screen.getByRole('button', { name: 'panel.settings.deck.titleStyle.bold' })).not.toBeDisabled();
  });

  it('shows the units select defaulting to Auto and persists a change to Fahrenheit', () => {
    renderInspector([{ action: { type: 'weather', units: 'auto' } }]);
    fireEvent.click(screen.getByRole('button', { name: 'panel.widget.weather.settings.temperature' }));
    fireEvent.click(screen.getByRole('option', { name: 'panel.widget.weather.settings.fahrenheit' }));

    fireEvent.click(screen.getByRole('button', { name: 'panel.widget.weather.settings.temperature' }));
    expect(screen.getByRole('option', { name: 'panel.widget.weather.settings.fahrenheit' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows the current location and clears it back to auto', () => {
    renderInspector([{ action: { type: 'weather', units: 'auto', lat: 1, lon: 2, city: 'Berlin', cc: 'DE' } }]);
    expect(screen.getByText('panel.widget.weather.settings.currentLocation')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'panel.widget.weather.settings.clearLocation' }));
    expect(screen.queryByText('panel.widget.weather.settings.currentLocation')).toBeNull();
  });

  it('shows the location search field on a keyboard surface with no location yet', () => {
    renderInspector([{ action: { type: 'weather', units: 'auto' } }]);
    expect(screen.getByPlaceholderText('panel.widget.weather.settings.searchLocation')).toBeInTheDocument();
  });

  it('shows a desktop-only badge instead of the search field on a keyboard-less surface with no location', () => {
    render(<Harness initialSlots={[{ action: { type: 'weather', units: 'auto' } }]} surface="y70" />);
    expect(screen.queryByPlaceholderText('panel.widget.weather.settings.searchLocation')).toBeNull();
    expect(screen.getByText('common.desktopOnly')).toBeInTheDocument();
  });
});

describe('DeckKeyInspector - soundpad action', () => {
  const sounds = {
    state: 'ready',
    sounds: [
      { index: 1, title: 'Air horn', url: 'C:\\s\\horn.mp3' },
      { index: 2, title: 'Bruh', url: 'C:\\s\\bruh.wav' },
    ],
  };

  async function renderOn(platform: string, slots: DeckSlot[] = [{}]) {
    vi.mocked(pingService).mockResolvedValue({ platform } as Awaited<ReturnType<typeof pingService>>);
    renderInspector(slots);
    await waitFor(() => expect(pingService).toHaveBeenCalled());
    await act(async () => {});
  }

  afterEach(() => {
    vi.mocked(pingService).mockReset();
    vi.mocked(pingService).mockResolvedValue(null);
    vi.mocked(fetchService).mockReset();
    vi.mocked(fetchService).mockResolvedValue(null);
  });

  it('is offered only when the service runs on Windows', async () => {
    await renderOn('windows');
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.soundpad' })).toBeInTheDocument();
  });

  it('is not offered on a macOS host', async () => {
    await renderOn('macos');
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.action.soundpad' })).not.toBeInTheDocument();
  });

  it('lists Soundpad sounds and binds the picked one by index and file', async () => {
    vi.mocked(fetchService).mockImplementation(async (path: string) => (path === '/system/soundpad/sounds' ? sounds : null) as never);
    await renderOn('windows', [{ action: { type: 'soundpad', op: 'play' } }]);
    fireEvent.click(await screen.findByLabelText('panel.settings.deck.soundpad.sound'));
    fireEvent.click(await screen.findByRole('option', { name: 'Bruh' }));
    await waitFor(() => expect(screen.getByLabelText('panel.settings.deck.soundpad.sound')).toHaveTextContent('Bruh'));
  });

  it('says so when Soundpad is not running', async () => {
    vi.mocked(fetchService).mockImplementation(async (path: string) => (path === '/system/soundpad/sounds' ? { state: 'notRunning', sounds: [] } : null) as never);
    await renderOn('windows', [{ action: { type: 'soundpad', op: 'play' } }]);
    expect(await screen.findByText('panel.settings.deck.soundpad.notRunning')).toBeInTheDocument();
  });
});

describe('DeckKeyInspector - playAudio action', () => {
  afterEach(() => {
    vi.mocked(isWindowsAppShell).mockReturnValue(false);
    vi.mocked(isMacAppShell).mockReturnValue(false);
  });

  it('offers Play Audio inside the System category', () => {
    renderInspector();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.playAudio' })).toBeInTheDocument();
  });

  it('picking Play Audio assigns the default action (empty path, full volume)', () => {
    expect(defaultActionFor('playAudio')).toEqual({ type: 'playAudio', path: '', volume: 100 });

    renderInspector();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.playAudio' }));

    const pathInput = document.querySelector('[class*=pathRow] input') as HTMLInputElement;
    expect(pathInput.value).toBe('');
    const slider = screen.getByRole('slider', { name: 'panel.settings.deck.volume' }) as HTMLInputElement;
    expect(slider.value).toBe('100');
  });

  it('typing a path persists it', () => {
    renderInspector([{ action: { type: 'playAudio', path: '', volume: 100 } }]);
    const input = document.querySelector('[class*=pathRow] input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'C:\\sounds\\boop.wav' } });
    expect(screen.getByDisplayValue('C:\\sounds\\boop.wav')).toBeInTheDocument();
  });

  it('shows Browse inside the Windows app shell and fills the path from the picked file', async () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    vi.mocked(pickSystemPath).mockResolvedValueOnce('C:\\sounds\\boop.wav');
    renderInspector([{ action: { type: 'playAudio', path: '', volume: 100 } }]);

    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.browse' }));
    expect(await screen.findByDisplayValue('C:\\sounds\\boop.wav')).toBeInTheDocument();
    expect(vi.mocked(pickSystemPath)).toHaveBeenCalledWith(false);
  });

  it('hides Browse in a plain browser tab (no app shell)', () => {
    renderInspector([{ action: { type: 'playAudio', path: '', volume: 100 } }]);
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.browse' })).toBeNull();
  });

  it('renders the volume slider at the stored value', () => {
    renderInspector([{ action: { type: 'playAudio', path: '/tmp/x.wav', volume: 42 } }]);
    const slider = screen.getByRole('slider', { name: 'panel.settings.deck.volume' }) as HTMLInputElement;
    expect(slider.value).toBe('42');
  });

  it('defaults the slider to full volume when volume is unset', () => {
    renderInspector([{ action: { type: 'playAudio', path: '/tmp/x.wav' } }]);
    const slider = screen.getByRole('slider', { name: 'panel.settings.deck.volume' }) as HTMLInputElement;
    expect(slider.value).toBe('100');
  });

  it('is nestable inside a sequence step (a one-shot press, unlike weather/monitoring)', () => {
    renderInspector();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.sequence' }));
    fireEvent.click(screen.getByText('panel.settings.deck.sequence.addStep'));
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.actionType' }));
    // The step's own Select popup renders its options as <li>, distinct from
    // the top-level category picker's <button> entries (see the hotkeySwitch
    // nesting test above for the same distinction).
    const playAudioOptions = screen.getAllByRole('option', { name: 'panel.settings.deck.action.playAudio' });
    expect(playAudioOptions.some(o => o.tagName === 'LI')).toBe(true);
  });
});

describe('DeckKeyInspector action picker - search', () => {
  it('filters kinds by localized label and hides categories with zero matches', () => {
    renderInspector();
    fireEvent.change(screen.getByRole('textbox', { name: 'panel.settings.deck.actionSearch' }), { target: { value: 'hotkey' } });

    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkeySwitch' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.action.launchApp' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.category.navigation' })).toBeNull();
  });

  it('clearing the search restores every category', () => {
    renderInspector();
    const search = screen.getByRole('textbox', { name: 'panel.settings.deck.actionSearch' });
    fireEvent.change(search, { target: { value: 'hotkey' } });
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.launchApp' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'panel.settings.deck.category.navigation' })).toBeInTheDocument();
  });

  it('hides the search bar on a keyboard-less surface (Y70)', () => {
    render(<Harness initialSlots={[{}]} surface="y70" />);
    expect(screen.queryByRole('textbox', { name: 'panel.settings.deck.actionSearch' })).toBeNull();
    // Every action is still offered - only the search affordance is gone.
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.launchApp' })).toBeInTheDocument();
  });

  it('shows the search bar on Y70 when desktopEditor is set (the routed device-page split editor)', () => {
    render(<Harness initialSlots={[{}]} surface="y70" desktopEditor />);
    expect(screen.getByRole('textbox', { name: 'panel.settings.deck.actionSearch' })).toBeInTheDocument();
  });
});

describe('DeckKeyInspector - openFile/openFolder Browse button', () => {
  afterEach(() => {
    vi.mocked(isWindowsAppShell).mockReturnValue(false);
    vi.mocked(isMacAppShell).mockReturnValue(false);
    vi.mocked(isRelayActive).mockReturnValue(false);
    vi.mocked(isDirectActive).mockReturnValue(false);
  });

  it('hides Browse in a plain browser tab (no app shell)', () => {
    renderInspector([{ action: { type: 'openFile', path: '' } }]);
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.browse' })).toBeNull();
  });

  it('shows Browse inside the Windows app shell', () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    renderInspector([{ action: { type: 'openFile', path: '' } }]);
    expect(screen.getByRole('button', { name: 'panel.settings.deck.browse' })).toBeInTheDocument();
  });

  it('shows Browse inside the macOS app shell', () => {
    vi.mocked(isMacAppShell).mockReturnValue(true);
    renderInspector([{ action: { type: 'openFolder', path: '' } }]);
    expect(screen.getByRole('button', { name: 'panel.settings.deck.browse' })).toBeInTheDocument();
  });

  it('hides Browse over an active relay session even inside the app shell', () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    vi.mocked(isRelayActive).mockReturnValue(true);
    renderInspector([{ action: { type: 'openFile', path: '' } }]);
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.browse' })).toBeNull();
  });

  it('hides Browse over an active direct-connect session even inside the app shell', () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    vi.mocked(isDirectActive).mockReturnValue(true);
    renderInspector([{ action: { type: 'openFile', path: '' } }]);
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.browse' })).toBeNull();
  });

  it('hides Browse on a keyboard-less surface (Y70) even inside the app shell', () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    render(<Harness initialSlots={[{ action: { type: 'openFile', path: '' } }]} surface="y70" />);
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.browse' })).toBeNull();
  });

  it('passes folder=false for openFile and fills the input with the picked path', async () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    vi.mocked(pickSystemPath).mockResolvedValueOnce('C:\\Users\\me\\notes.txt');
    renderInspector([{ action: { type: 'openFile', path: '' } }]);

    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.browse' }));

    expect(await screen.findByDisplayValue('C:\\Users\\me\\notes.txt')).toBeInTheDocument();
    expect(vi.mocked(pickSystemPath)).toHaveBeenCalledWith(false);
  });

  it('passes folder=true for openFolder', async () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    vi.mocked(pickSystemPath).mockResolvedValueOnce('C:\\Users\\me\\Documents');
    renderInspector([{ action: { type: 'openFolder', path: '' } }]);

    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.browse' }));

    await waitFor(() => expect(vi.mocked(pickSystemPath)).toHaveBeenCalledWith(true));
  });

  it('a cancelled dialog leaves the existing path untouched', async () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    vi.mocked(pickSystemPath).mockResolvedValueOnce(null);
    renderInspector([{ action: { type: 'openFolder', path: 'C:\\existing' } }]);

    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.browse' }));
    await waitFor(() => expect(vi.mocked(pickSystemPath)).toHaveBeenCalled());

    expect(screen.getByDisplayValue('C:\\existing')).toBeInTheDocument();
  });

  it('the path input stays hand-editable after Browse renders', () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    renderInspector([{ action: { type: 'openFile', path: '' } }]);

    const input = document.querySelector('[class*=pathRow] input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'C:\\typed\\path.txt' } });
    expect(screen.getByDisplayValue('C:\\typed\\path.txt')).toBeInTheDocument();
  });

  it('disables Browse while the dialog is open, re-enabling once it resolves', async () => {
    vi.mocked(isWindowsAppShell).mockReturnValue(true);
    let resolvePick: (path: string | null) => void = () => {};
    vi.mocked(pickSystemPath).mockReturnValueOnce(new Promise(resolve => { resolvePick = resolve; }));
    renderInspector([{ action: { type: 'openFile', path: '' } }]);

    const browse = screen.getByRole('button', { name: 'panel.settings.deck.browse' });
    fireEvent.click(browse);
    expect(browse).toBeDisabled();

    resolvePick(null);
    await waitFor(() => expect(browse).not.toBeDisabled());
  });
});

describe('DeckKeyInspector - Icon Color stays live on the Custom image tab', () => {
  // The Icon Color swatch is the first "Auto" button in DOM order - the Icon
  // section renders above the Title section (see "section order" above),
  // whose own text-color swatch shares the same colorAuto label.
  const iconColorSwatch = () => screen.getAllByRole('button', { name: 'panel.settings.deck.colorAuto' })[0];

  it('keeps the swatch row enabled on Custom, since the color shows through a transparent image', () => {
    renderInspector([{ action: { type: 'hotkey', keys: '' } }]);
    fireEvent.click(screen.getByRole('button', { name: 'panel.iconPicker.custom' }));
    expect(iconColorSwatch()).not.toBeDisabled();
    expect(screen.getAllByRole('button', { name: 'panel.settings.deck.colorTransparent' })[0]).not.toBeDisabled();
  });

  it('does not dim any of the monitoring swatches (no IconPicker there at all)', () => {
    renderInspector([{ action: MONITORING_ACTION }]);
    for (const swatch of screen.getAllByRole('button', { name: 'panel.settings.deck.colorAuto' })) {
      expect(swatch).not.toBeDisabled();
    }
  });
});

describe('DeckKeyInspector - Transparent background swatch', () => {
  const transparentChips = () => screen.getAllByRole('button', { name: 'panel.settings.deck.colorTransparent' });

  it('offers Transparent on the key background row but not the title text color row', () => {
    renderInspector([{ action: { type: 'hotkey', keys: '' }, label: 'Hi', title: { show: true } }]);
    // Two swatch rows are visible (key color + title text color); only the
    // background one carries the chip.
    expect(screen.getAllByText('panel.settings.deck.colorAuto')).toHaveLength(2);
    expect(transparentChips()).toHaveLength(1);
  });

  it('stores "transparent" (active chip) and Auto clears it back to unset', () => {
    renderInspector([{ action: { type: 'hotkey', keys: '' } }]);
    expect(transparentChips()[0].className).not.toContain(styles.activeSwatch);
    fireEvent.click(transparentChips()[0]);
    expect(transparentChips()[0].className).toContain(styles.activeSwatch);
    fireEvent.click(screen.getAllByRole('button', { name: 'panel.settings.deck.colorAuto' })[0]);
    expect(transparentChips()[0].className).not.toContain(styles.activeSwatch);
  });

  it('offers Transparent only on the Background row of a monitoring tile', () => {
    renderInspector([{ action: MONITORING_ACTION }]);
    // Background / graph accent / name color rows; only Background gets the chip.
    expect(screen.getAllByText('panel.settings.deck.colorAuto')).toHaveLength(3);
    expect(transparentChips()).toHaveLength(1);
  });
});

describe('DeckKeyInspector - IconPicker remounts per slot (no sticky tab across slots)', () => {
  function SlotSwitchHarness() {
    const [config, setConfig] = useState<DeckConfig>({
      pages: [{
        slots: [
          { action: { type: 'hotkey', keys: '' }, icon: { kind: 'image', value: 'abc' } },
          { action: { type: 'openUrl', url: '' } },
        ],
      }],
    });
    const [selected, setSelected] = useState(0);
    const target = makePresetDeckTarget(testPreset(config, 2, 1), { cols: 2, rows: 1 }, 'physical', setConfig);
    return (
      <>
        <button type="button" onClick={() => setSelected(1)}>select second slot</button>
        <DeckKeyInspector
          target={target}
          page={0}
          folderPath={[]}
          onFolderPathChange={() => {}}
          selectedSlot={selected}
          onSelectedSlotChange={setSelected}
        />
      </>
    );
  }

  it('resets to the new slot\'s own tab instead of keeping the previously selected slot\'s tab', () => {
    render(<SlotSwitchHarness />);
    expect(screen.getByRole('button', { name: 'panel.iconPicker.custom' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByText('select second slot'));

    expect(screen.getByRole('button', { name: 'panel.iconPicker.auto' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'panel.iconPicker.custom' })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('DeckKeyInspector - delete action', () => {
  it('renders no delete control when onDeleteSlot is omitted (every existing caller)', () => {
    render(<Harness initialSlots={[{ action: { type: 'hotkey', keys: '' } }]} />);
    expect(screen.queryByText('panel.settings.deck.deleteKey')).toBeNull();
  });

  it('renders the delete control at the bottom of the editor once a binding exists, and it calls onDeleteSlot', () => {
    const onDeleteSlot = vi.fn();
    render(<Harness initialSlots={[{ action: { type: 'hotkey', keys: '' } }]} onDeleteSlot={onDeleteSlot} />);

    const title = screen.getByText('panel.settings.deck.titleStyle.section');
    const deleteBtn = screen.getByRole('button', { name: 'panel.settings.deck.deleteKey' });
    expect(isBefore(title, deleteBtn)).toBe(true);

    fireEvent.click(deleteBtn);
    expect(onDeleteSlot).toHaveBeenCalledTimes(1);
  });

  it('hides the delete control for an unbound (empty) slot, even when onDeleteSlot is provided', () => {
    render(<Harness initialSlots={[{}]} onDeleteSlot={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.deleteKey' })).toBeNull();
  });

  it('hides the delete control on the picker-only pane (nothing to delete there)', () => {
    render(<Harness initialSlots={[{ action: { type: 'hotkey', keys: '' } }]} part="picker" onDeleteSlot={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.deleteKey' })).toBeNull();
  });

  it('clearing the slot via onDeleteSlot hides the editor fields - the panel closes reactively, with no separate close call needed', () => {
    function SelfClearingHarness({ initialSlots }: { initialSlots: DeckSlot[] }) {
      const [config, setConfig] = useState<DeckConfig>({ pages: [{ slots: initialSlots }] });
      const target = makePresetDeckTarget(testPreset(config, initialSlots.length, 1), { cols: initialSlots.length, rows: 1 }, 'physical', setConfig);
      return (
        <DeckKeyInspector
          target={target}
          page={0}
          folderPath={[]}
          onFolderPathChange={() => {}}
          selectedSlot={0}
          onSelectedSlotChange={() => {}}
          onDeleteSlot={() => target.updateSlot(0, [], 0, {})}
        />
      );
    }
    render(<SelfClearingHarness initialSlots={[{ action: { type: 'hotkey', keys: '' } }]} />);
    expect(screen.getByText('panel.settings.deck.titleStyle.section')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.deleteKey' }));

    expect(screen.queryByText('panel.settings.deck.titleStyle.section')).toBeNull();
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.deleteKey' })).toBeNull();
  });
});

describe('DeckKeyInspector - empty key hint (split editor pane)', () => {
  it('shows the pick-an-action hint when an unbound key is selected in the editor pane', () => {
    render(<Harness initialSlots={[{}]} part="editor" />);
    expect(screen.getByText('panel.settings.deck.emptyKeyHint')).toBeInTheDocument();
  });

  it('hides the hint once the selected key has a binding', () => {
    render(<Harness initialSlots={[{ action: { type: 'hotkey', keys: '' } }]} part="editor" />);
    expect(screen.queryByText('panel.settings.deck.emptyKeyHint')).toBeNull();
  });

  it('never shows the hint on the picker-only pane', () => {
    render(<Harness initialSlots={[{}]} part="picker" />);
    expect(screen.queryByText('panel.settings.deck.emptyKeyHint')).toBeNull();
  });

  it('leaves the stacked touch-widget layout unchanged - no hint for an unbound key there', () => {
    render(<Harness initialSlots={[{}]} part="all" />);
    expect(screen.queryByText('panel.settings.deck.emptyKeyHint')).toBeNull();
  });
});

describe('DeckKeyInspector - privileged action authoring lock (phone companion)', () => {
  it('disables privileged action kinds and shows the desktop-only hint on a phone session', () => {
    renderWidgetInspector([{}], { surface: 'phone' });
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.openFile' })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.openFolder' })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.text' })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.playAudio' })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkeySwitch' })).toBeDisabled();
    // An ordinary kind stays fully choosable.
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.launchApp' })).not.toBeDisabled();
    expect(screen.getByText('panel.settings.deck.desktopOnlyAction')).toBeInTheDocument();
  });

  it('clicking a disabled privileged kind does not assign it to the slot', () => {
    renderWidgetInspector([{}], { surface: 'phone' });
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' }));
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.queryByText('panel.settings.deck.hotkey')).toBeNull();
  });

  it('leaves every kind choosable, and drops the hint, when the desktop app is editing this phone panel', () => {
    renderWidgetInspector([{}], { surface: 'phone', desktopEditor: true });
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' })).not.toBeDisabled();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.text' })).not.toBeDisabled();
    expect(screen.queryByText('panel.settings.deck.desktopOnlyAction')).toBeNull();
  });

  it('leaves every kind choosable on a non-phone surface (y70, wired to this host)', () => {
    renderWidgetInspector([{}], { surface: 'y70' });
    expect(screen.getByRole('option', { name: 'panel.settings.deck.action.hotkey' })).not.toBeDisabled();
    expect(screen.queryByText('panel.settings.deck.desktopOnlyAction')).toBeNull();
  });

  it('locks the nested action-type dropdown for a sequence step too', () => {
    renderWidgetInspector([{}], { surface: 'phone' });
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.action.sequence' }));
    fireEvent.click(screen.getByText('panel.settings.deck.sequence.addStep'));
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.actionType' }));

    // Two "hotkey" entries exist once the step's own Select popup is open: the
    // outer category picker's <button> and the popup's own <li>; disambiguate
    // the same way the deckBrightness/deckSleep test above does.
    const hotkeyOptions = screen.getAllByRole('option', { name: 'panel.settings.deck.action.hotkey' });
    const nestedHotkeyOption = hotkeyOptions.find(o => o.tagName === 'LI');
    expect(nestedHotkeyOption).toHaveAttribute('aria-disabled', 'true');
  });

  it('disables an existing hotkey key\'s capture button and preset picker, and shows the desktop-only badge', () => {
    renderWidgetInspector([{ action: { type: 'hotkey', keys: 'ctrl+c' } }], { surface: 'phone' });
    expect(screen.getByText('ctrl+c').closest('button')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'panel.settings.deck.hotkeyPreset.placeholder' })).toBeDisabled();
    expect(screen.getByText('common.desktopOnly')).toBeInTheDocument();
  });

  it('disables both hotkeySwitch capture fields when locked', () => {
    renderWidgetInspector([{ action: { type: 'hotkeySwitch', keysA: 'ctrl+1', keysB: 'ctrl+2' } }], { surface: 'phone' });
    expect(screen.getByText('ctrl+1').closest('button')).toBeDisabled();
    expect(screen.getByText('ctrl+2').closest('button')).toBeDisabled();
  });

  it('disables an existing text key\'s textarea when locked', () => {
    const { container } = renderWidgetInspector([{ action: { type: 'text', text: 'hello' } }], { surface: 'phone' });
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea).toBeDisabled();
    expect(textarea).toHaveAttribute('readonly');
    expect(screen.getByText('common.desktopOnly')).toBeInTheDocument();
  });

  it('disables an existing openFile key\'s path input when locked', () => {
    renderWidgetInspector([{ action: { type: 'openFile', path: 'C:\\a.txt' } }], { surface: 'phone' });
    const pathInput = screen.getByDisplayValue('C:\\a.txt');
    expect(pathInput).toBeDisabled();
    expect(pathInput).toHaveAttribute('readonly');
  });

  it('disables an existing playAudio key\'s path input and volume slider when locked', () => {
    renderWidgetInspector([{ action: { type: 'playAudio', path: '/tmp/boop.wav', volume: 80 } }], { surface: 'phone' });
    expect(screen.getByDisplayValue('/tmp/boop.wav')).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'panel.settings.deck.volume' })).toBeDisabled();
  });

  it('leaves an existing privileged key\'s fields fully editable when the desktop app is editing this phone panel', () => {
    const { container } = renderWidgetInspector([{ action: { type: 'text', text: 'hello' } }], { surface: 'phone', desktopEditor: true });
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea).not.toBeDisabled();
    expect(textarea).not.toHaveAttribute('readonly');
    expect(screen.queryByText('common.desktopOnly')).toBeNull();
  });
});

describe('capture ops', () => {
  const capture = { type: 'system' as const, action: { op: 'volumeUp' as const } };

  it('a physical target offers screenshot and screen recording', async () => {
    render(<Harness initialSlots={[{ action: capture }]} part="editor" />);
    fireEvent.click(await screen.findByLabelText('panel.settings.deck.systemOp'));
    expect(await screen.findByRole('option', { name: 'panel.settings.deck.system.screenshot' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.system.screenRecord' })).toBeInTheDocument();
  });

  it('a widget target offers them too', async () => {
    renderWidgetInspector([{ action: capture }]);
    fireEvent.click(await screen.findByLabelText('panel.settings.deck.systemOp'));
    expect(await screen.findByRole('option', { name: 'panel.settings.deck.system.screenshot' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.system.screenRecord' })).toBeInTheDocument();
  });
});

describe('DeckKeyInspector - goto key on a re-chunked deck (NEX-629)', () => {
  it('lists AUTHORED pages and shows the authored page the fitted goto target points at', () => {
    // Authored page 0 is full, so it splits into two fitted pages and authored page 1 starts at fitted page 2.
    const full = Array.from({ length: 4 }, (_, i) => ({ label: `k${i}` }));
    const config: DeckConfig = { pages: [{ slots: full }, { slots: [{ action: { type: 'page', op: 'goto', target: 1 } }] }] };
    const target = makePresetDeckTarget(testPreset(config, 4, 1), { cols: 4, rows: 1 }, 'widget', vi.fn());
    expect(target.authoredPageStarts).toEqual([0, 2]);
    render(
      <DeckKeyInspector
        target={target}
        page={2}
        folderPath={[]}
        onFolderPathChange={() => {}}
        selectedSlot={1}
        onSelectedSlotChange={() => {}}
      />,
    );
    // Two authored pages are offered (not three fitted ones) and the second is the one selected.
    fireEvent.click(screen.getByLabelText('panel.settings.deck.targetPage'));
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
  });
});

describe('Panel page target on a physical Stream Deck', () => {
  const pages = (...ids: string[]) => ({ layoutSchemaVersion: 2, surface: 'y70', pages: ids.map(id => ({ id, widgets: [] })) });
  const panels = [
    { id: 'one-page', displayName: 'One page', capabilities: { surface: 'y70' }, layout: pages('a') },
    { id: 'mouse-monitor', displayName: 'Mouse monitor', displayId: 'd1', capabilities: { surface: 'monitor' }, layout: pages('b', 'c') },
    { id: 'curated-monitor', displayName: 'Curated monitor', displayId: 'd2', capabilities: { surface: 'monitor', family: 'horizon' }, layout: pages('d', 'e') },
    { id: 'touch-monitor', displayName: 'Touch monitor', displayId: 'd3', capabilities: { surface: 'monitor', touch: true }, layout: pages('f', 'g') },
  ];
  const mountWith = (action: DeckAction) => {
    vi.mocked(fetchService).mockImplementation((path: string) => Promise.resolve(path === '/panel/devices' ? { devices: panels } : null) as never);
    const onChange = vi.fn();
    render(<ActionEditor action={action} onChange={onChange} showType={false} allowed={[]} />);
    return onChange;
  };
  afterEach(() => { vi.mocked(fetchService).mockResolvedValue(null); });

  it('seeds a fresh key with the first panel that shows several pages, promoted monitors included', async () => {
    const onChange = mountWith({ type: 'panelPage', op: 'goto' });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ type: 'panelPage', op: 'goto', deviceId: 'curated-monitor', pageId: 'd' }));
  });

  it.each([
    { type: 'panelPage', op: 'goto', pageId: 'page-3' },
    { type: 'panelPage', op: 'next' },
  ] as DeckAction[])('viewing a key set up on a panel leaves it as it is (%o)', async action => {
    const onChange = mountWith(action);
    await waitFor(() => expect(fetchService).toHaveBeenCalledWith('/panel/devices'));
    await act(async () => { await Promise.resolve(); });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the target panel when the key is edited on that panel', () => {
    const onChange = vi.fn();
    const value = {
      deviceId: 'touch-monitor', pages: [{ id: 'f', label: 'First', widgets: [] }, { id: 'g', label: 'Second', widgets: [] }], activePageId: 'f',
      goToPageId: vi.fn(), stepPage: vi.fn(), setPageIcon: vi.fn(), reorderPages: vi.fn(),
    };
    render(
      <PanelPagesProvider value={value}>
        <ActionEditor action={{ type: 'panelPage', op: 'goto', deviceId: 'touch-monitor', pageId: 'f' }} onChange={onChange} showType={false} allowed={[]} />
      </PanelPagesProvider>,
    );
    fireEvent.click(screen.getByLabelText('panel.settings.deck.targetPage'));
    fireEvent.click(screen.getByRole('option', { name: 'Second' }));
    expect(onChange).toHaveBeenLastCalledWith({ type: 'panelPage', op: 'goto', deviceId: 'touch-monitor', pageId: 'g' });
    fireEvent.click(screen.getByLabelText('panel.settings.deck.panelPage.op'));
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.panelPage.next' }));
    expect(onChange).toHaveBeenLastCalledWith({ type: 'panelPage', op: 'next', deviceId: 'touch-monitor' });
  });
});

describe('One key per panel page within a Deck', () => {
  const panelPages = {
    deviceId: 'this-panel',
    pages: [{ id: 'p1', label: 'First', widgets: [] }, { id: 'p2', label: 'Second', widgets: [] }, { id: 'p3', label: 'Third', widgets: [] }],
    activePageId: 'p1', goToPageId: vi.fn(), stepPage: vi.fn(), setPageIcon: vi.fn(), reorderPages: vi.fn(),
  } as never;
  const goto = (pageId?: string): DeckAction => ({ type: 'panelPage', op: 'goto', ...(pageId === undefined ? {} : { pageId }) });
  const pageOf = (s: DeckSlot | undefined) => (s?.action as { pageId?: string } | undefined)?.pageId;

  function mount(slots: DeckSlot[]) {
    const latest: { config: DeckConfig } = { config: { pages: [{ slots }] } };
    function Host() {
      const [config, setConfig] = useState<DeckConfig>(latest.config);
      latest.config = config;
      const target = makePresetDeckTarget(testPreset(config, 3, 1), { cols: 3, rows: 1 }, 'physical', setConfig);
      return (
        <PanelPagesProvider value={panelPages}>
          <DeckKeyInspector target={target} page={0} folderPath={[]} onFolderPathChange={() => {}} selectedSlot={0} onSelectedSlotChange={() => {}} />
        </PanelPagesProvider>
      );
    }
    render(<Host />);
    return latest;
  }
  const pick = (name: string) => {
    fireEvent.click(screen.getByLabelText('panel.settings.deck.targetPage'));
    fireEvent.click(screen.getByRole('option', { name }));
  };

  it('picking a page another key goes to asks first, and Swap pages trades the two pages', () => {
    const deck = mount([{ action: goto('p1') }, { label: 'Stats', action: goto('p2') }, {}]);
    pick('Second');
    expect(screen.getByText('panel.settings.deck.panelPage.inUse.body')).toBeTruthy();
    expect(pageOf(deck.config.pages[0].slots[0])).toBe('p1');
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.panelPage.inUse.swap' }));
    expect(deck.config.pages[0].slots.map(pageOf)).toEqual(['p2', 'p1', undefined]);
  });

  it('a key naming the panel showing the Deck counts as going to the same page', () => {
    const deck = mount([{ action: goto('p1') }, { action: { type: 'panelPage', op: 'goto', deviceId: 'this-panel', pageId: 'p2' } }, {}]);
    pick('Second');
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.panelPage.inUse.swap' }));
    expect(deck.config.pages[0].slots.map(pageOf)).toEqual(['p2', 'p1', undefined]);
  });

  it('Cancel leaves both keys as they were', () => {
    const deck = mount([{ action: goto('p1') }, { action: goto('p2') }, {}]);
    pick('Second');
    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
    expect(screen.queryByText('panel.settings.deck.panelPage.inUse.body')).toBeNull();
    expect(deck.config.pages[0].slots.map(pageOf)).toEqual(['p1', 'p2', undefined]);
  });

  it('a swap from a key with no page leaves the other key on Choose a page', () => {
    const deck = mount([{ action: goto('') }, { action: goto('p2') }, {}]);
    pick('Second');
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.panelPage.inUse.swap' }));
    expect(deck.config.pages[0].slots.map(pageOf)).toEqual(['p2', '', undefined]);
  });

  it('picking a free page writes it without asking', () => {
    const deck = mount([{ action: goto('p1') }, { action: goto('p2') }, {}]);
    pick('Third');
    expect(screen.queryByText('panel.settings.deck.panelPage.inUse.body')).toBeNull();
    expect(deck.config.pages[0].slots.map(pageOf)).toEqual(['p3', 'p2', undefined]);
  });

  it.each([
    ['no page chosen', ''],
    ['a deleted page', 'gone'],
  ])('a key on %s shows Choose a page and is not re-pointed', (_, pageId) => {
    const deck = mount([{ action: goto(pageId) }, { action: goto('p1') }, {}]);
    expect(screen.getByLabelText('panel.settings.deck.targetPage').textContent).toContain('panel.settings.deck.panelPage.choosePage');
    expect(pageOf(deck.config.pages[0].slots[0])).toBe(pageId);
  });

  it('a fresh key starts on the first page no other key goes to', async () => {
    const deck = mount([{ action: goto() }, { action: goto('p1') }, { action: goto('p2') }]);
    await waitFor(() => expect(pageOf(deck.config.pages[0].slots[0])).toBe('p3'));
  });

  it('a fresh key starts on Choose a page when every page is taken', async () => {
    const deck = mount([{ action: goto() }, { action: goto('p1') }, { folder: { slots: [{ action: goto('p2') }, { action: goto('p3') }] } }]);
    await waitFor(() => expect(pageOf(deck.config.pages[0].slots[0])).toBe(''));
  });
});
