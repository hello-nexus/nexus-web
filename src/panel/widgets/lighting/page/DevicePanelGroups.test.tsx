import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DevicePanel } from './DevicePanel';
import type { LightingDevice } from '../../../../api/lighting';
import { MAX_DEVICE_GROUPS, type DeviceGroup } from '../../../../lib/deviceGroups';
import styles from '../LightingPage.module.scss';

vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
    language: 'en',
  }),
}));

const identify = vi.hoisted(() => ({ api: vi.fn(() => Promise.resolve(null)), flash: vi.fn() }));
vi.mock('../../../../api/lighting', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../api/lighting')>()),
  identifyLightingDevice: identify.api,
}));
vi.mock('../../../../lib/identifyFlash', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../lib/identifyFlash')>()),
  startIdentify: identify.flash,
}));

const device = (id: string, name: string, extra: Partial<LightingDevice> = {}): LightingDevice => ({
  id, name, ledsOn: true, ledCount: 10,
  canvasX: 0, canvasY: 0, canvasW: 1, canvasH: 1, canvasRotation: 0,
  ...extra,
});

const devices = [device('d1', 'Strip one'), device('d2', 'Strip two'), device('d3', 'Strip three')];

function renderPanel(groups: DeviceGroup[], onGroupsChange = vi.fn()) {
  render(
    <DevicePanel
      devices={devices}
      selectedIds={new Set()}
      onSetSelection={() => {}}
      onTogglePower={() => {}}
      onSetPower={() => {}}
      onToggleControlled={() => {}}
      onSetControlled={() => {}}
      lightingOff={false}
      onOpenSettings={() => {}}
      groups={groups}
      onGroupsChange={onGroupsChange}
    />,
  );
  return onGroupsChange;
}

describe('DevicePanel user groups', () => {
  it('renders every card at the top level with no groups', () => {
    renderPanel([]);
    expect(screen.getByText('Strip one')).toBeTruthy();
    expect(screen.getByText('Strip three')).toBeTruthy();
  });

  it('renders a group header and keeps its members rendered once', () => {
    renderPanel([{ id: 'g1', name: 'Desk', members: ['d2'] }]);
    expect(screen.getByText('Desk')).toBeTruthy();
    expect(screen.getAllByText('Strip two')).toHaveLength(1);
  });

  it('shows an empty group so a freshly created one is visible', () => {
    renderPanel([{ id: 'g1', name: 'Desk', members: [] }]);
    expect(screen.getByText('Desk')).toBeTruthy();
  });

  it('adds a group from the rail button', () => {
    const onGroupsChange = renderPanel([]);
    fireEvent.click(screen.getByText('lighting.devices.groupAdd'));
    expect(onGroupsChange).toHaveBeenCalledTimes(1);
    expect(onGroupsChange.mock.calls[0][0]).toHaveLength(1);
  });

  it('hides the add button once the cap is reached', () => {
    const full = Array.from({ length: MAX_DEVICE_GROUPS }, (_, i) => ({ id: `g${i}`, name: `G${i}`, members: [] }));
    renderPanel(full);
    expect(screen.queryByText('lighting.devices.groupAdd')).toBeNull();
  });

  it('deletes a group from its header menu, leaving the cards behind', () => {
    const onGroupsChange = renderPanel([{ id: 'g1', name: 'Desk', members: ['d2'] }]);
    fireEvent.click(screen.getByRole('button', { name: /groupActions.*Desk/ }));
    fireEvent.click(screen.getByRole('button', { name: /groupDelete/ }));
    expect(onGroupsChange).toHaveBeenCalledWith([]);
  });

  it('renames a group from its header title', () => {
    const onGroupsChange = renderPanel([{ id: 'g1', name: 'Desk', members: ['d2'] }]);
    fireEvent.click(screen.getAllByRole('button', { name: /groupActions/ })[0]);
    fireEvent.click(screen.getByText('lighting.devices.rename'));
    const input = screen.getByDisplayValue('Desk');
    fireEvent.change(input, { target: { value: 'Shelf' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onGroupsChange).toHaveBeenCalledWith([{ id: 'g1', name: 'Shelf', members: ['d2'] }]);
  });

  it('offers no add button when the rail is not groupable', () => {
    render(
      <DevicePanel
        devices={devices}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
      />,
    );
    expect(screen.queryByText('lighting.devices.groupAdd')).toBeNull();
  });

  it('keeps an emptied group where it sat, rather than sliding it to the tail', () => {
    // 'after' is what holds the slot: the group owns no card to anchor to.
    renderPanel([{ id: 'g1', name: 'Desk', members: [], after: 'd1' }]);
    const rail = document.querySelectorAll('[class*="deviceCard"], [class*="motherboardGroup"]');
    const labels = Array.from(rail).map(el => el.textContent ?? '');
    const groupAt = labels.findIndex(l => l.includes('Desk'));
    const lastAt = labels.findIndex(l => l.includes('Strip three'));
    expect(groupAt).toBeGreaterThanOrEqual(0);
    expect(groupAt).toBeLessThan(lastAt);
  });

  it('renames a group from the header title', () => {
    const onGroupsChange = renderPanel([{ id: 'g1', name: 'Desk', members: ['d2'] }]);
    fireEvent.click(screen.getAllByRole('button', { name: /groupActions/ })[0]);
    fireEvent.click(screen.getByText('lighting.devices.rename'));
    const input = screen.getByDisplayValue('Desk');
    fireEvent.change(input, { target: { value: 'Shelf' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onGroupsChange.mock.calls[0][0][0].name).toBe('Shelf');
  });
});

// One device's zones (the keeb's keys + underglow) stack into one card under
// the device name, with no group header; a motherboard's headers keep theirs.
describe('DevicePanel split card', () => {
  const keeb = [
    device('keeb:tkl-1:keys', 'HYTE Keeb TKL - Keys', { parentDeviceId: 'keeb:tkl-1', zoneIndex: 0, deviceId: 'keeb:tkl-1' }),
    device('keeb:tkl-1:underglow', 'HYTE Keeb TKL - Underglow', { parentDeviceId: 'keeb:tkl-1', zoneIndex: 1, deviceId: 'keeb:tkl-1' }),
  ];
  // The T1 board: each port is its own device under the board, and one port
  // carries a three-product chain.
  const port = (suffix: string, deviceSuffix: string, name: string, ledCount: number) =>
    device(`openrgb-C000-${suffix}`, `B850I AORUS PRO - ${name}`, { parentDeviceId: 'openrgb-C000', zoneIndex: 0, deviceId: `openrgb-C000-${deviceSuffix}`, ledCount });
  const board = [
    port('0', '0', 'ARGB_V2_1', 8),
    port('2', '2', 'LED_C', 1),
    port('1:z0', '1', 'ARGB_V2_2 - QX Fan 1', 34),
    port('1:z1', '1', 'ARGB_V2_2 - Generic ARGB Strip - 20 LED 2', 20),
    port('1:z2', '1', 'ARGB_V2_2 - Corsair QL Fan - 34 LED 3', 34),
  ];

  function renderRail(list: LightingDevice[], onSetSelection = vi.fn(), selectedIds = new Set<string>()) {
    render(
      <DevicePanel
        devices={list}
        selectedIds={selectedIds}
        onSetSelection={onSetSelection}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
      />,
    );
    return onSetSelection;
  }

  it('stacks the keeb into one card: the name once in a header row, then a block per zone', () => {
    renderRail(keeb);
    expect(screen.queryByRole('button', { name: /motherboardHeader/ })).toBeNull();
    const stack = document.querySelector(`.${styles.deviceCardStack}`);
    expect(stack).not.toBeNull();
    const name = stack!.querySelector(`.${styles.deviceCardStackName}`);
    expect(name?.textContent).toBe('HYTE Keeb TKL');
    expect(screen.getAllByText('HYTE Keeb TKL')).toHaveLength(1);
    const members = stack!.querySelectorAll(`.${styles.deviceCard}`);
    expect(members).toHaveLength(2);
    expect(members[0].textContent).toContain('Keys');
    expect(members[1].textContent).toContain('Underglow');
    expect(screen.queryByText('HYTE Keeb TKL - Keys')).toBeNull();
  });

  it('puts the header first, seams every zone to the row above, and rounds only the last', () => {
    renderRail(keeb);
    const stack = document.querySelector(`.${styles.deviceCardStack}`)!;
    expect(stack.firstElementChild?.className).toContain(styles.deviceCardStackHeader);
    const members = stack.querySelectorAll(`.${styles.deviceCard}`);
    expect(members[0].className).toContain(styles.deviceCardStacked);
    expect(members[0].className).not.toContain(styles.deviceCardStackLast);
    expect(members[1].className).toContain(styles.deviceCardStacked);
    expect(members[1].className).toContain(styles.deviceCardStackLast);
  });

  it('selects each zone of the stack on its own', () => {
    const onSetSelection = renderRail(keeb);
    fireEvent.click(screen.getByText('Underglow'));
    expect(onSetSelection).toHaveBeenCalledWith(new Set(['keeb:tkl-1:underglow']), 'keeb:tkl-1:underglow');
    fireEvent.click(screen.getByText('Keys'));
    expect(onSetSelection).toHaveBeenLastCalledWith(new Set(['keeb:tkl-1:keys']), 'keeb:tkl-1:keys');
  });

  it('clicking the one selected zone clears the selection, as the cooling cards do', () => {
    const onSetSelection = renderRail(keeb, vi.fn(), new Set(['keeb:tkl-1:keys']));
    fireEvent.click(screen.getByText('Keys'));
    expect(onSetSelection).toHaveBeenCalledWith(new Set(), null);
  });

  it('clicking a stack header that is wholly selected clears the selection', () => {
    const ids = new Set(['keeb:tkl-1:keys', 'keeb:tkl-1:underglow']);
    const onSetSelection = renderRail(keeb, vi.fn(), ids);
    fireEvent.click(screen.getByText('HYTE Keeb TKL'));
    expect(onSetSelection).toHaveBeenCalledWith(new Set(), null);
  });

  it('shows each zone its own LED count and no total on the header', () => {
    renderRail([{ ...keeb[0], ledCount: 96 }, { ...keeb[1], ledCount: 51 }]);
    expect(screen.getByText('96')).toBeTruthy();
    expect(screen.getByText('51')).toBeTruthy();
    const header = document.querySelector(`.${styles.deviceCardStackHeader}`);
    expect(header?.textContent).toBe('HYTE Keeb TKL');
  });

  it('gives each zone of the stack its own menu', () => {
    renderRail(keeb);
    expect(screen.getAllByRole('button', { name: 'lighting.devices.moreActions' })).toHaveLength(2);
  });

  it('gives a board one row per port under its group header: cards, and a split for the chained port', () => {
    renderRail(board);
    expect(screen.getByRole('button', { name: /motherboardHeader/ })).toBeTruthy();
    expect(screen.getByText('B850I AORUS PRO')).toBeTruthy();
    expect(screen.getByText('ARGB_V2_1')).toBeTruthy();
    expect(screen.getByText('LED_C')).toBeTruthy();
    const stacks = document.querySelectorAll(`.${styles.deviceCardStack}`);
    expect(stacks).toHaveLength(1);
    expect(stacks[0].querySelector(`.${styles.deviceCardStackHeader}`)?.textContent).toBe('ARGB_V2_2');
    expect(stacks[0].querySelectorAll(`.${styles.deviceCard}`)).toHaveLength(3);
    expect(screen.getByText('QX Fan 1')).toBeTruthy();
    expect(screen.getByText('Generic ARGB Strip - 20 LED 2')).toBeTruthy();
    expect(screen.getByText('Corsair QL Fan - 34 LED 3')).toBeTruthy();
    expect(screen.queryByText(/ARGB_V2_2 - /)).toBeNull();
  });

  it('selects one product of a chained port on its own', () => {
    const onSetSelection = renderRail(board);
    fireEvent.click(screen.getByText('Generic ARGB Strip - 20 LED 2'));
    expect(onSetSelection).toHaveBeenCalledWith(new Set(['openrgb-C000-1:z1']), 'openrgb-C000-1:z1');
  });
});

// The header row is the device: a click selects every zone under it, and its
// kebab carries the group header's device-level rows.
describe('DevicePanel split card header', () => {
  const keeb = [
    device('keeb:tkl-1:keys', 'HYTE Keeb TKL - Keys', { parentDeviceId: 'keeb:tkl-1', zoneIndex: 0, deviceId: 'keeb:tkl-1' }),
    device('keeb:tkl-1:underglow', 'HYTE Keeb TKL - Underglow', { parentDeviceId: 'keeb:tkl-1', zoneIndex: 1, deviceId: 'keeb:tkl-1' }),
  ];
  const port = (suffix: string, deviceSuffix: string, name: string) =>
    device(`openrgb-C000-${suffix}`, `B850I AORUS PRO - ${name}`, { parentDeviceId: 'openrgb-C000', zoneIndex: 0, deviceId: `openrgb-C000-${deviceSuffix}` });
  const board = [
    port('0', '0', 'ARGB_V2_1'),
    port('1:z0', '1', 'ARGB_V2_2 - QX Fan 1'),
    port('1:z1', '1', 'ARGB_V2_2 - Generic ARGB Strip - 20 LED 2'),
    port('1:z2', '1', 'ARGB_V2_2 - Corsair QL Fan - 34 LED 3'),
  ];

  function renderRail(list: LightingDevice[], over: Partial<React.ComponentProps<typeof DevicePanel>> = {}) {
    const mocks = { onSetSelection: vi.fn(), onSetPower: vi.fn(), onSetControlled: vi.fn(), onRenameDevice: vi.fn(), onOpenSettings: vi.fn() };
    render(
      <DevicePanel
        devices={list}
        selectedIds={new Set()}
        onSetSelection={mocks.onSetSelection}
        onTogglePower={() => {}}
        onSetPower={mocks.onSetPower}
        onToggleControlled={() => {}}
        onSetControlled={mocks.onSetControlled}
        lightingOff={false}
        onOpenSettings={mocks.onOpenSettings}
        onRenameDevice={mocks.onRenameDevice}
        {...over}
      />,
    );
    return mocks;
  }
  const headerName = (name: string) => {
    const el = Array.from(document.querySelectorAll(`.${styles.deviceCardStackName}`)).find(n => n.textContent === name);
    if (!el) throw new Error(name);
    return el;
  };
  const openMenu = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`groupActions.*${name}`) }));

  it('selects every zone of the device when the header is clicked', () => {
    const { onSetSelection } = renderRail(keeb);
    fireEvent.click(headerName('HYTE Keeb TKL'));
    expect(onSetSelection).toHaveBeenCalledWith(new Set(['keeb:tkl-1:keys', 'keeb:tkl-1:underglow']), 'keeb:tkl-1:keys');
  });

  it('selects all three products of a chained port from its header', () => {
    const { onSetSelection } = renderRail(board);
    fireEvent.click(headerName('ARGB_V2_2'));
    expect(onSetSelection).toHaveBeenCalledWith(
      new Set(['openrgb-C000-1:z0', 'openrgb-C000-1:z1', 'openrgb-C000-1:z2']), 'openrgb-C000-1:z0');
  });

  it('adds the whole device to a selection with the modifier held', () => {
    const { onSetSelection } = renderRail([device('d9', 'Strip'), ...keeb], { selectedIds: new Set(['d9']) });
    fireEvent.click(headerName('HYTE Keeb TKL'), { metaKey: true, ctrlKey: true });
    expect(onSetSelection).toHaveBeenCalledWith(new Set(['d9', 'keeb:tkl-1:keys', 'keeb:tkl-1:underglow']), 'keeb:tkl-1:keys');
  });

  it('takes a fully selected device back out with the modifier held', () => {
    const { onSetSelection } = renderRail([device('d9', 'Strip'), ...keeb], { selectedIds: new Set(['d9', 'keeb:tkl-1:keys', 'keeb:tkl-1:underglow']) });
    fireEvent.click(headerName('HYTE Keeb TKL'), { metaKey: true, ctrlKey: true });
    expect(onSetSelection).toHaveBeenCalledWith(new Set(['d9']), 'd9');
  });

  it('selects on a name click and never opens an editor there', () => {
    const { onSetSelection } = renderRail(keeb);
    fireEvent.click(headerName('HYTE Keeb TKL'));
    expect(screen.queryByDisplayValue('HYTE Keeb TKL')).toBeNull();
    expect(onSetSelection).toHaveBeenCalledTimes(1);
  });

  it('leaves the resting name inside the drag handle and fences off only the open editor', () => {
    renderRail(keeb);
    expect(headerName('HYTE Keeb TKL').closest('[data-no-dnd]')).toBeNull();
    openMenu('HYTE Keeb TKL');
    fireEvent.click(screen.getByText('lighting.devices.rename'));
    expect(screen.getByDisplayValue('HYTE Keeb TKL').closest('[data-no-dnd]')).not.toBeNull();
  });

  it('lays the header out as the name, then the menu arrow last', () => {
    renderRail(keeb);
    const header = document.querySelector(`.${styles.deviceCardStackHeader}`)!;
    // The name rides inside a display:contents wrapper, so it is the first
    // child's content rather than the first child itself.
    expect(header.children[0].contains(header.querySelector(`.${styles.deviceCardStackName}`))).toBe(true);
    expect(header.children).toHaveLength(2);
    expect(header.lastElementChild?.tagName).toBe('BUTTON');
    expect(header.lastElementChild?.getAttribute('aria-haspopup')).toBe('menu');
  });

  it('orders the header menu the way a card orders its own rows', () => {
    renderRail(keeb.map(d => ({ ...d, deviceName: 'Desk keyboard' })));
    openMenu('Desk keyboard');
    const rows = screen.getAllByRole('button').map(b => b.textContent ?? '').filter(x => x.startsWith('lighting.'));
    expect(rows).toEqual([
      'lighting.ledMap.settings',
      'lighting.devices.menuLightsOff',
      'lighting.devices.menuControlOff',
      'lighting.devices.identify',
      'lighting.devices.rename',
      'lighting.devices.resetName',
    ]);
  });

  it('identifies every zone of the device from the header menu, not only the first', () => {
    identify.api.mockClear();
    identify.flash.mockClear();
    renderRail(keeb);
    openMenu('HYTE Keeb TKL');
    fireEvent.click(screen.getByRole('button', { name: /devices\.identify/ }));
    expect(identify.flash.mock.calls.map(c => c[0])).toEqual(['keeb:tkl-1:keys', 'keeb:tkl-1:underglow']);
    expect(identify.api.mock.calls.map(c => c[0])).toEqual(['keeb:tkl-1:keys', 'keeb:tkl-1:underglow']);
  });

  it('skips zones with no LEDs when identifying, and drops the row when none has any', () => {
    identify.flash.mockClear();
    renderRail([keeb[0], { ...keeb[1], ledCount: 0 }]);
    openMenu('HYTE Keeb TKL');
    fireEvent.click(screen.getByRole('button', { name: /devices\.identify/ }));
    expect(identify.flash.mock.calls.map(c => c[0])).toEqual(['keeb:tkl-1:keys']);
    fireEvent.click(screen.getByRole('button', { name: /devices\.identify/ }));
  });

  it('opens the LED map editor for the device from the header menu', () => {
    const { onOpenSettings } = renderRail(board);
    openMenu('ARGB_V2_2');
    fireEvent.click(screen.getByRole('button', { name: /ledMap\.settings/ }));
    expect(onOpenSettings).toHaveBeenCalledWith('openrgb-C000-1:z0');
  });

  it('offers the same rows from a right-click on the header', () => {
    const { onOpenSettings } = renderRail(keeb);
    fireEvent.contextMenu(headerName('HYTE Keeb TKL'));
    fireEvent.click(screen.getByRole('button', { name: /ledMap\.settings/ }));
    expect(onOpenSettings).toHaveBeenCalledWith('keeb:tkl-1:keys');
  });

  it('turns every zone of the device off from the header menu', () => {
    const { onSetPower } = renderRail(keeb);
    openMenu('HYTE Keeb TKL');
    fireEvent.click(screen.getByRole('button', { name: /menuLightsOff/ }));
    expect(onSetPower).toHaveBeenCalledWith('keeb:tkl-1:keys', false);
    expect(onSetPower).toHaveBeenCalledWith('keeb:tkl-1:underglow', false);
  });

  it('offers to turn the device on once every zone is off', () => {
    const { onSetPower } = renderRail(keeb.map(d => ({ ...d, ledsOn: false })));
    openMenu('HYTE Keeb TKL');
    fireEvent.click(screen.getByRole('button', { name: /menuLightsOn/ }));
    expect(onSetPower).toHaveBeenCalledWith('keeb:tkl-1:keys', true);
    expect(onSetPower).toHaveBeenCalledWith('keeb:tkl-1:underglow', true);
  });

  it('releases every zone of the device from Nexus Control from the header menu', () => {
    const { onSetControlled } = renderRail(keeb);
    openMenu('HYTE Keeb TKL');
    fireEvent.click(screen.getByRole('button', { name: /menuControlOff/ }));
    expect(onSetControlled).toHaveBeenCalledWith('keeb:tkl-1:keys', false);
    expect(onSetControlled).toHaveBeenCalledWith('keeb:tkl-1:underglow', false);
  });

  it('renames the device from the header menu, keyed on the device id', () => {
    const { onRenameDevice } = renderRail(keeb);
    openMenu('HYTE Keeb TKL');
    fireEvent.click(screen.getByText('lighting.devices.rename'));
    const input = screen.getByDisplayValue('HYTE Keeb TKL');
    fireEvent.change(input, { target: { value: '  Desk keyboard  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRenameDevice).toHaveBeenCalledWith('keeb:tkl-1', 'Desk keyboard');
  });

  it('shows the device rename in the header and offers to reset it', () => {
    const { onRenameDevice } = renderRail(keeb.map(d => ({ ...d, parentName: 'Desk keyboard' })));
    expect(headerName('Desk keyboard')).toBeTruthy();
    openMenu('Desk keyboard');
    fireEvent.click(screen.getByRole('button', { name: /resetName/ }));
    expect(onRenameDevice).toHaveBeenCalledWith('keeb:tkl-1', '');
  });

  it('renames a board port from its header, keyed on the port device id', () => {
    const { onRenameDevice } = renderRail(board);
    openMenu('ARGB_V2_2');
    expect(screen.queryByText('lighting.devices.resetName')).toBeNull();
    fireEvent.click(screen.getByText('lighting.devices.rename'));
    const input = screen.getByDisplayValue('ARGB_V2_2');
    fireEvent.change(input, { target: { value: 'Front fans' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRenameDevice).toHaveBeenCalledWith('openrgb-C000-1', 'Front fans');
  });

  it('shows a port rename in its header and offers to reset it', () => {
    const { onRenameDevice } = renderRail(board.map(d => d.deviceId === 'openrgb-C000-1' ? { ...d, deviceName: 'Front fans' } : d));
    expect(headerName('Front fans')).toBeTruthy();
    expect(screen.getByText('ARGB_V2_1')).toBeTruthy();
    openMenu('Front fans');
    fireEvent.click(screen.getByRole('button', { name: /resetName/ }));
    expect(onRenameDevice).toHaveBeenCalledWith('openrgb-C000-1', '');
  });

  it('tints the header while any zone under it is selected, with no border of its own', () => {
    renderRail(keeb, { selectedIds: new Set(['keeb:tkl-1:underglow']) });
    const header = document.querySelector(`.${styles.deviceCardStackHeader}`)!;
    expect(header.className).toContain(styles.deviceCardStackHeaderSelected);
    expect(header.className).not.toContain(styles.deviceCardSelected);
    const members = document.querySelectorAll(`.${styles.deviceCardStack} .${styles.deviceCard}`);
    expect(members[0].className).not.toContain(styles.deviceCardSelected);
    expect(members[1].className).toContain(styles.deviceCardSelected);
  });

  it('drops the header tint once nothing under it is selected', () => {
    renderRail([device('d9', 'Strip'), ...keeb], { selectedIds: new Set(['d9']) });
    const header = document.querySelector(`.${styles.deviceCardStackHeader}`)!;
    expect(header.className).not.toContain(styles.deviceCardStackHeaderSelected);
  });

  it('leaves the header a plain label with no rename handler', () => {
    renderRail(keeb, { onRenameDevice: undefined });
    openMenu('HYTE Keeb TKL');
    expect(screen.getByRole('button', { name: /menuControlOff/ })).toBeTruthy();
    expect(screen.queryByText('lighting.devices.rename')).toBeNull();
  });
});

// Groups nest two deep: a group in a group, or a group inside a hardware
// group. The card menus make one from a selection; the headers select one.
describe('DevicePanel nested groups', () => {
  const port = (suffix: string, name: string) =>
    device(`openrgb-C000-${suffix}`, `B850I AORUS PRO - ${name}`, { parentDeviceId: 'openrgb-C000', zoneIndex: 0, deviceId: `openrgb-C000-${suffix}`, iconType: 'motherboard' });
  const board = [port('0', 'ARGB_V2_1'), port('1', 'ARGB_V2_2'), port('2', 'LED_C')];

  function renderRail(list: LightingDevice[], groups: DeviceGroup[], selectedIds = new Set<string>()) {
    const onGroupsChange = vi.fn();
    const onSetSelection = vi.fn();
    render(
      <DevicePanel
        devices={list}
        selectedIds={selectedIds}
        onSetSelection={onSetSelection}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        groups={groups}
        onGroupsChange={onGroupsChange}
      />,
    );
    return { onGroupsChange, onSetSelection };
  }
  const openMenu = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));

  it('renders a group inside a group, each card once', () => {
    renderRail(devices, [
      { id: 'p', name: 'Desk', members: ['d1'], after: '' },
      { id: 'n', name: 'Lamp', members: ['d2'], parent: 'p', after: 'd1' },
    ]);
    expect(screen.getByText('Desk')).toBeTruthy();
    expect(screen.getByText('Lamp')).toBeTruthy();
    expect(screen.getAllByText('Strip two')).toHaveLength(1);
    const nested = screen.getByText('Lamp').closest(`.${styles.motherboardGroup}`)!;
    expect(screen.getByText('Desk').closest(`.${styles.motherboardGroup}`)!.contains(nested)).toBe(true);
  });

  it('renders a group inside a hardware group with the zone it holds', () => {
    renderRail(board, [{ id: 'inner', name: 'Fans', members: ['openrgb-C000-1'], parent: 'mb:openrgb-C000', after: 'openrgb-C000-0' }]);
    const boardSection = screen.getByRole('button', { name: /motherboardHeader/ }).closest(`.${styles.motherboardGroup}`)!;
    const inner = screen.getByText('Fans').closest(`.${styles.motherboardGroup}`)!;
    expect(boardSection.contains(inner)).toBe(true);
    expect(inner.textContent).toContain('ARGB_V2_2');
    expect(screen.getAllByText('ARGB_V2_2')).toHaveLength(1);
  });

  it('gives a hardware group an icon and a user group none', () => {
    renderRail(board, [{ id: 'g1', name: 'Desk', members: [] }]);
    const boardHeader = screen.getByRole('button', { name: /motherboardHeader/ });
    expect(boardHeader.querySelector('svg')).not.toBeNull();
    const userHeader = screen.getByRole('button', { name: 'Desk' });
    expect(userHeader.querySelector('svg.lucide-chevron-right, svg.lucide-chevron-down')).not.toBeNull();
    expect(userHeader.querySelectorAll('svg')).toHaveLength(1);
  });

  it('makes a group from a card, in place, from its menu', () => {
    const { onGroupsChange } = renderRail(devices, []);
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.devices.moreActions' })[0]);
    fireEvent.click(screen.getByText('lighting.devices.moveToNewGroup'));
    expect(onGroupsChange).toHaveBeenCalledTimes(1);
    const groups: DeviceGroup[] = onGroupsChange.mock.calls[0][0];
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ members: ['d1'], parent: null, after: '' });
  });

  it('makes a group from a whole selection when it sits in one container', () => {
    const { onGroupsChange } = renderRail(devices, [], new Set(['d1', 'd3']));
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.devices.moreActions' })[0]);
    fireEvent.click(screen.getByText('lighting.devices.moveToNewGroupCount.other:{"count":2}'));
    const groups: DeviceGroup[] = onGroupsChange.mock.calls[0][0];
    expect(groups[0]).toMatchObject({ members: ['d1', 'd3'], parent: null });
  });

  it('offers no group for a selection spanning two containers', () => {
    renderRail(devices, [{ id: 'g1', name: 'Desk', members: ['d2'] }], new Set(['d1', 'd2']));
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.devices.moreActions' })[0]);
    expect(screen.queryByText(/moveToNewGroupCount/)).toBeNull();
  });

  it('makes a group inside a hardware group from its zones', () => {
    const { onGroupsChange } = renderRail(board, [], new Set(['openrgb-C000-1', 'openrgb-C000-2']));
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.devices.moreActions' })[1]);
    fireEvent.click(screen.getByText('lighting.devices.moveToNewGroupCount.other:{"count":2}'));
    const groups: DeviceGroup[] = onGroupsChange.mock.calls[0][0];
    expect(groups[0]).toMatchObject({ members: ['openrgb-C000-1', 'openrgb-C000-2'], parent: 'mb:openrgb-C000', after: 'openrgb-C000-0' });
  });

  it('refuses a third level: no group row inside a nested group', () => {
    renderRail(devices, [
      { id: 'p', name: 'Desk', members: [], after: '' },
      { id: 'n', name: 'Lamp', members: ['d2'], parent: 'p', after: '' },
    ]);
    // The nested card renders first: its group is pinned to the top.
    const menus = screen.getAllByRole('button', { name: 'lighting.devices.moreActions' });
    expect(menus[0].closest(`.${styles.deviceCard}`)?.textContent).toContain('Strip two');
    fireEvent.click(menus[0]);
    expect(screen.queryByText('lighting.devices.moveToNewGroup')).toBeNull();
  });

  it('selects every card of a group from its header menu', () => {
    const { onSetSelection } = renderRail(devices, [{ id: 'g1', name: 'Desk', members: ['d1', 'd3'] }]);
    openMenu(/groupActions.*Desk/);
    fireEvent.click(screen.getByText('lighting.devices.selectGroupCount.other:{"count":2}'));
    expect(onSetSelection).toHaveBeenCalledWith(new Set(['d1', 'd3']), 'd1');
  });

  it('selects every zone of a hardware group from its header menu', () => {
    const { onSetSelection } = renderRail(board, []);
    openMenu(/groupActions/);
    fireEvent.click(screen.getByText('lighting.devices.selectGroupCount.other:{"count":3}'));
    expect(onSetSelection).toHaveBeenCalledWith(new Set(['openrgb-C000-0', 'openrgb-C000-1', 'openrgb-C000-2']), 'openrgb-C000-0');
  });

  it('lets a hardware group make a group of itself from its header menu', () => {
    const { onGroupsChange } = renderRail(board, []);
    openMenu(/groupActions/);
    fireEvent.click(screen.getByText('lighting.devices.moveToNewGroup'));
    const groups: DeviceGroup[] = onGroupsChange.mock.calls[0][0];
    expect(groups[0]).toMatchObject({ members: ['mb:openrgb-C000'], parent: null, after: '' });
  });

  it('keeps a hardware group that holds a group out of any other group', () => {
    renderRail(board, [
      { id: 'inner', name: 'Fans', members: ['openrgb-C000-1'], parent: 'mb:openrgb-C000' },
      { id: 'root', name: 'Desk', members: [] },
    ]);
    openMenu(/groupActions.*motherboardHeader|groupActions.*B850I/);
    expect(screen.queryByText('lighting.devices.moveToNewGroup')).toBeNull();
    expect(screen.queryByText('lighting.devices.moveToGroup')).toBeNull();
  });
});

// Stacked cards: one selection, a badge in the corner, stack rows on the menus.
describe('DevicePanel stacks', () => {
  const port = (suffix: string, name: string) =>
    device(`openrgb-C000-${suffix}`, `B850I AORUS PRO - ${name}`, { parentDeviceId: 'openrgb-C000', zoneIndex: 0, deviceId: `openrgb-C000-${suffix}` });
  const board = [port('0', 'ARGB_V2_1'), port('1', 'ARGB_V2_2'), port('2', 'LED_C')];
  const stacks = [{ id: 'l1', name: '', members: ['d1', 'd2'] }];

  function renderRail(list: LightingDevice[], stackList: typeof stacks, selectedIds = new Set<string>(), over: Partial<React.ComponentProps<typeof DevicePanel>> = {}) {
    const onStacksChange = vi.fn();
    const onSetSelection = vi.fn();
    const onSetPower = vi.fn();
    render(
      <DevicePanel
        devices={list}
        selectedIds={selectedIds}
        onSetSelection={onSetSelection}
        onTogglePower={() => {}}
        onSetPower={onSetPower}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        groups={[]}
        onGroupsChange={() => {}}
        stacks={stackList}
        onStacksChange={onStacksChange}
        {...over}
      />,
    );
    return { onStacksChange, onSetSelection, onSetPower };
  }
  const menus = () => screen.getAllByRole('button', { name: 'lighting.devices.moreActions' });

  it('badges a stacked card and not a loose one', () => {
    renderRail(devices, stacks);
    expect(screen.getAllByLabelText('lighting.devices.stackedCount.other:{"count":2}')).toHaveLength(2);
  });

  it('marks a color-tuned card beside its stack badge', () => {
    renderRail(devices, stacks, new Set(), { colorTunedIds: new Set(['d1']) });
    const mark = screen.getByLabelText('lighting.colorTuning.title');
    expect(mark.nextElementSibling?.getAttribute('aria-label')).toBe('lighting.devices.stackedCount.other:{"count":2}');
  });

  it('selects the whole stack from one card, and clears it from one card', () => {
    const { onSetSelection } = renderRail(devices, stacks);
    fireEvent.click(screen.getByText('Strip one'));
    expect(onSetSelection).toHaveBeenCalledWith(new Set(['d1', 'd2']), 'd1');
  });

  it('clears the whole stack when its one selected card is clicked again', () => {
    const { onSetSelection } = renderRail(devices, stacks, new Set(['d1', 'd2']));
    fireEvent.click(screen.getByText('Strip two'));
    expect(onSetSelection).toHaveBeenCalledWith(new Set(), null);
  });

  it('powers the whole stack from one card', () => {
    const { onSetPower } = renderRail(devices, stacks);
    fireEvent.click(menus()[0]);
    fireEvent.click(screen.getByText('lighting.devices.menuLightsOff'));
    expect(onSetPower).toHaveBeenCalledWith('d1', false);
    expect(onSetPower).toHaveBeenCalledWith('d2', false);
  });

  it('stacks an eligible selection from the bulk menu', () => {
    const { onStacksChange } = renderRail(devices, [], new Set(['d2', 'd3']));
    fireEvent.click(menus()[1]);
    fireEvent.click(screen.getByText('lighting.devices.stackCount.other:{"count":2}'));
    expect(onStacksChange.mock.calls[0][0][0]).toMatchObject({ members: ['d2', 'd3'] });
  });

  it('offers no stack for a selection spanning containers', () => {
    renderRail([...devices, ...board], [], new Set(['d1', 'openrgb-C000-0']));
    fireEvent.click(menus()[0]);
    expect(screen.queryByText(/stackCount/)).toBeNull();
  });

  it('unstacks from a stacked card and from the bulk menu of the whole stack', () => {
    const { onStacksChange } = renderRail(devices, stacks);
    fireEvent.click(menus()[0]);
    fireEvent.click(screen.getByText('lighting.devices.unstack'));
    expect(onStacksChange).toHaveBeenCalledWith([]);
  });

  it('stacks a hardware group from its header, whatever its rows', () => {
    const { onStacksChange } = renderRail(board, []);
    fireEvent.click(screen.getByRole('button', { name: /groupActions/ }));
    fireEvent.click(screen.getByText('lighting.devices.stackCount.other:{"count":3}'));
    expect(onStacksChange.mock.calls[0][0][0]).toMatchObject({ name: 'B850I AORUS PRO', members: ['openrgb-C000-0', 'openrgb-C000-1', 'openrgb-C000-2'] });
  });

  it('offers unstack on a header whose members are one stack', () => {
    const { onStacksChange } = renderRail(board, [{ id: 'l', name: 'B850I', members: ['openrgb-C000-0', 'openrgb-C000-1', 'openrgb-C000-2'] }]);
    fireEvent.click(screen.getByRole('button', { name: /groupActions/ }));
    fireEvent.click(screen.getByText('lighting.devices.unstack'));
    expect(onStacksChange).toHaveBeenCalledWith([]);
  });
});

describe('DevicePanel pins', () => {
  const pins = {
    d1: { kind: 'animate' as const, effect: 'plasma' },
    // d2 and d3 follow the global mode.
  };
  function renderPinPanel(over: Partial<React.ComponentProps<typeof DevicePanel>> = {}) {
    const onSetPin = vi.fn();
    render(
      <DevicePanel
        devices={devices}
        pins={pins}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        pinSource="Aurora"
        pinTargetName={pin => pin.effect ?? ''}
        onSetPin={onSetPin}
        {...over}
      />,
    );
    return { onSetPin };
  }
  const menuOf = (name: string) => {
    const card = screen.getByText(name).closest(`.${styles.deviceCard}`)!;
    fireEvent.click(card.querySelector('[aria-label="lighting.devices.moreActions"]')!);
  };
  const row = (re: RegExp) => screen.queryAllByRole('button').find(b => re.test(b.textContent ?? '')) ?? null;

  it('puts the pin only on the pinned card, and a press unpins it', () => {
    const { onSetPin } = renderPinPanel();
    expect(screen.getAllByRole('button', { name: /^lighting\.pin\.(pinTo|pinnedTo)/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'lighting.pin.pinnedTo:{"name":"plasma"}' }));
    expect(onSetPin).toHaveBeenLastCalledWith(['d1'], false);
  });

  it('outlines exactly the cards the next pick lands on', () => {
    renderPinPanel({ pickTargetIds: new Set(['d2', 'd3']) });
    const outlined = ['Strip one', 'Strip two', 'Strip three']
      .filter(n => screen.getByText(n).closest(`.${styles.deviceCard}`)!.className.includes(styles.deviceCardTarget));
    expect(outlined).toEqual(['Strip two', 'Strip three']);
  });

  it('offers Pin on a following card and Unpin on a pinned one', () => {
    const { onSetPin } = renderPinPanel();
    menuOf('Strip two');
    fireEvent.click(row(/^lighting\.devices\.pinlighting\.pin\.pinDesc$/)!);
    expect(onSetPin).toHaveBeenLastCalledWith(['d2'], true);
  });

  it('counts, and reaches, exactly the members each row can act on in a selection', () => {
    const { onSetPin } = renderPinPanel({ selectedIds: new Set(['d1', 'd2', 'd3']) });
    menuOf('Strip one');
    fireEvent.click(row(/pinCount\.other:\{"count":2\}/)!);
    expect(onSetPin).toHaveBeenLastCalledWith(['d2', 'd3'], true);
    fireEvent.click(row(/unpinCount\.one:\{"count":1\}/)!);
    expect(onSetPin).toHaveBeenLastCalledWith(['d1'], false);
  });

  it('offers only Unpin where nothing can be pinned', () => {
    const { onSetPin } = renderPinPanel({
      pinSource: null,
      pinDisabledReason: 'lighting.pin.disabledMedia',
      selectedIds: new Set(['d1', 'd2', 'd3']),
    });
    expect(screen.queryByRole('button', { name: 'lighting.pin.disabledMedia' })).toBeNull();
    expect(onSetPin).not.toHaveBeenCalled();
    menuOf('Strip one');
    expect(row(/^lighting\.devices\.pinCount/)).toBeNull();
    expect(row(/unpinCount\.one/)).not.toBeNull();
  });
});

describe('DevicePanel firmware-played devices', () => {
  const strimer = device('lianli-wireless:64F271E566E1:z0', 'Strimer 24-Pin', { deviceId: 'lianli-wireless:64F271E566E1', parentDeviceId: 'lianli-wireless' });

  function renderFirmware(onFirmwareTakeControl = vi.fn(), onOpenDevicePage = vi.fn()) {
    render(
      <DevicePanel
        devices={[strimer, devices[0]]}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        firmwareDeviceIds={new Set(['lianli-wireless:64F271E566E1'])}
        onFirmwareTakeControl={onFirmwareTakeControl}
        onOpenDevicePage={onOpenDevicePage}
      />,
    );
    return onFirmwareTakeControl;
  }

  it('opens the device page of the handler that plays the animation', () => {
    const onOpenDevicePage = vi.fn();
    renderFirmware(vi.fn(), onOpenDevicePage);
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.devices.moreActions' })[0]);
    fireEvent.click(screen.getByText('lighting.devices.menuOpenDevicePage'));
    expect(onOpenDevicePage).toHaveBeenCalledWith('curated-lianli-wireless');
  });

  it('badges only the card whose device plays a stored animation', () => {
    renderFirmware();
    expect(screen.getAllByText('lighting.devices.hardwareControlBadge')).toHaveLength(1);
  });

  it('hands that device back to the engine from its menu', () => {
    const onFirmwareTakeControl = renderFirmware();
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.devices.moreActions' })[0]);
    fireEvent.click(screen.getByText('lighting.devices.menuTakeControl'));
    expect(onFirmwareTakeControl).toHaveBeenCalledWith('lianli-wireless:64F271E566E1');
  });
});

describe('DevicePanel board header chain of TL fans off the sync cable', () => {
  const link = device('openrgb-s-1-2:z0', 'Lian Li TL', {
    deviceId: 'openrgb-s-1-2', parentDeviceId: 'openrgb-s-1', devicePageReason: 'firmware', devicePageId: 'lianli-tl',
  });

  it('opens the TL page, not the board\'s', () => {
    const onOpenDevicePage = vi.fn();
    render(
      <DevicePanel
        devices={[link, devices[0]]}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        onOpenDevicePage={onOpenDevicePage}
      />,
    );
    const card = document.querySelector('[data-search-anchor="lighting-device:openrgb-s-1-2:z0"]') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'lighting.devices.moreActions' }));
    fireEvent.click(screen.getByText('lighting.devices.menuOpenDevicePage'));
    expect(onOpenDevicePage).toHaveBeenCalledWith('curated-lianli-tl');
  });
});

describe('DevicePanel wired hubs in firmware mode', () => {
  const port = (hub: string, n: number) => device(`${hub}:port${n}`, `${hub} Port ${n}`, { parentDeviceId: hub, deviceId: `${hub}:port${n}`, zoneIndex: n });

  function renderHubs(onLianLiTakeControl = vi.fn(), onOpenDevicePage = vi.fn()) {
    render(
      <DevicePanel
        devices={[port('lianli', 0), port('lianli2', 0)]}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        lianLiFirmwareHubs={new Set(['lianli2'])}
        onLianLiTakeControl={onLianLiTakeControl}
        onOpenDevicePage={onOpenDevicePage}
      />,
    );
    return onLianLiTakeControl;
  }

  it('opens that hub\'s device page from its card menu', () => {
    const onOpenDevicePage = vi.fn();
    renderHubs(vi.fn(), onOpenDevicePage);
    const card = document.querySelector('[data-search-anchor="lighting-device:lianli2:port0"]') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'lighting.devices.moreActions' }));
    fireEvent.click(screen.getByText('lighting.devices.menuOpenDevicePage'));
    expect(onOpenDevicePage).toHaveBeenCalledWith('curated-lianli2');
  });

  it('keeps the device page row off a card the engine drives', () => {
    renderHubs();
    const card = document.querySelector('[data-search-anchor="lighting-device:lianli:port0"]') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'lighting.devices.moreActions' }));
    expect(screen.queryByText('lighting.devices.menuOpenDevicePage')).toBeNull();
  });

  it('badges only the cards of the hub playing a firmware mode', () => {
    renderHubs();
    expect(screen.getAllByText('lighting.devices.hardwareControlBadge')).toHaveLength(1);
    const badged = screen.getByText('lighting.devices.hardwareControlBadge').closest('[data-search-anchor]');
    expect(badged?.getAttribute('data-search-anchor')).toBe('lighting-device:lianli2:port0');
  });

  it('takes that hub back from its card menu', () => {
    const onLianLiTakeControl = renderHubs();
    const card = document.querySelector('[data-search-anchor="lighting-device:lianli2:port0"]') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'lighting.devices.moreActions' }));
    fireEvent.click(screen.getByText('lighting.devices.menuTakeControl'));
    expect(onLianLiTakeControl).toHaveBeenCalledWith('lianli2');
  });
});

describe('DevicePanel deep-link anchors', () => {
  const hubPort = (n: number) => device(`lianli:port${n}`, `Lian Li Uni Hub - Port ${n}`, { parentDeviceId: 'lianli', zoneIndex: n });

  it('tags the Lian Li hub group and every card', () => {
    render(
      <DevicePanel
        devices={[hubPort(0), hubPort(1)]}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        groups={[]}
        onGroupsChange={() => {}}
      />,
    );
    expect(document.querySelector('[data-search-anchor="lighting-group:mb:lianli"]')).not.toBeNull();
    expect(document.querySelector('[data-search-anchor="lighting-device:lianli:port1"]')).not.toBeNull();
  });
});

describe('DevicePanel cards of devices controlled on their device page', () => {
  const umbra = device('umbra:z0', 'Asiahorse Umbra V2', { parentDeviceId: 'asiahorse-umbra', devicePageReason: 'firmware' });
  const strimer = device('strimer:atx:z0', 'Lian Li Strimer', {
    deviceId: 'strimer:atx', parentDeviceId: 'strimer', devicePageReason: 'argbInput',
  });

  function renderPage(onOpenDevicePage = vi.fn()) {
    render(
      <DevicePanel
        devices={[umbra, strimer, devices[0]]}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        firmwareDeviceIds={new Set(['strimer:atx'])}
        onFirmwareTakeControl={() => {}}
        onOpenDevicePage={onOpenDevicePage}
        onRenameDevice={() => {}}
        onGroupsChange={() => {}}
      />,
    );
    return onOpenDevicePage;
  }

  it('badges them as hardware control in the normal list', () => {
    renderPage();
    expect(screen.getAllByText('lighting.devices.hardwareControlBadge')).toHaveLength(2);
    expect(screen.getByText('Strip one')).toBeTruthy();
  });

  it.each([
    ['Asiahorse Umbra V2', 'lighting.devices.devicePageFirmwareTooltipLink'],
    ['Lian Li Strimer', 'lighting.devices.devicePageArgbTooltipLink'],
  ])('picks the badge tooltip by reason for %s', async (name, tooltip) => {
    renderPage();
    const card = screen.getByText(name).closest('[data-search-anchor]') as HTMLElement;
    const badge = card.querySelector('span[class*="deviceMetaBadge"] button') as HTMLElement;
    expect(badge).not.toBeNull();
    fireEvent.focus(badge);
    expect(await screen.findByText(tooltip)).toBeTruthy();
  });

  it('opens the curated device page from the badge of a card with no wireless chain', () => {
    const onOpenDevicePage = renderPage();
    const card = screen.getByText('Lian Li Strimer').closest('[data-search-anchor]') as HTMLElement;
    fireEvent.click(within(card).getByText('lighting.devices.hardwareControlBadge').closest('button') as HTMLElement);
    expect(onOpenDevicePage).toHaveBeenCalledWith('curated-strimer');
  });

  it('keeps the rename and move-to-group rows on the card menu', () => {
    renderPage();
    fireEvent.contextMenu(screen.getByText('Asiahorse Umbra V2'));
    expect(screen.getByText('lighting.devices.rename')).toBeTruthy();
    expect(screen.getByText('lighting.devices.moveToNewGroup')).toBeTruthy();
  });

  it('offers Open device page but no Take control, even when the own-effect table matches', () => {
    const onOpenDevicePage = renderPage();
    fireEvent.contextMenu(screen.getByText('Lian Li Strimer'));
    expect(screen.queryByText('lighting.devices.menuTakeControl')).toBeNull();
    fireEvent.click(screen.getByText('lighting.devices.menuOpenDevicePage'));
    expect(onOpenDevicePage).toHaveBeenCalledWith('curated-strimer');
  });
});

describe('DevicePanel unbound wireless cards', () => {
  const bound = device('lianli-wireless:AA:z0', 'Strimer 24-Pin', {
    deviceId: 'lianli-wireless:AA', parentDeviceId: 'lianli-wireless', parentName: 'Lian Li Wireless', zoneIndex: 0,
  });
  const unbound = device('lianli-wireless-unbound:BB', 'Strimer Wireless', { ledCount: 0, ledsOn: false });

  function renderWith(list: LightingDevice[], onOpen = vi.fn()) {
    render(
      <DevicePanel
        devices={list}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        unboundWireless={[unbound]}
        onOpenWirelessBinding={onOpen}
      />,
    );
    return onOpen;
  }

  const card = () => screen.getByRole('button', { name: 'Strimer Wireless, lighting.devices.needsBinding' });

  it('lands inside the Lian Li Wireless group, after its bound card, and opens the controller', () => {
    const onOpen = renderWith([bound, devices[0]]);
    const label = screen.getByText('Lian Li Wireless');
    let shared: HTMLElement | null = card();
    while (shared && !shared.contains(label)) shared = shared.parentElement;
    expect(shared).not.toBeNull();
    expect(shared!.contains(screen.getByText('Strip one'))).toBe(false);
    expect(shared!.contains(screen.getByText('Strimer 24-Pin'))).toBe(true);
    fireEvent.click(card());
    expect(onOpen).toHaveBeenCalledWith('BB');
  });

  it('falls back to the end of the list when no device of that controller is bound', () => {
    renderWith([devices[0]]);
    const after = screen.getByText('Strip one').compareDocumentPosition(card());
    expect(after & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('DevicePanel wireless chains with built-in effects', () => {
  const chainCard = (mac: string, parentName = 'Lian Li Wireless') =>
    device(`lianli-wireless:${mac}:z0`, `Chain ${mac}`, { deviceId: `lianli-wireless:${mac}`, parentDeviceId: 'lianli-wireless', parentName, zoneIndex: 0 });

  function renderChains(modes: Map<string, string | null>, firmware: string[] = [], withPage = true) {
    const onOpenWirelessEffects = vi.fn();
    const onOpenDevicePage = vi.fn();
    render(
      <DevicePanel
        devices={[chainCard('AA'), chainCard('BB')]}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        firmwareDeviceIds={new Set(firmware)}
        onOpenDevicePage={withPage ? onOpenDevicePage : undefined}
        wirelessEffectModes={modes}
        onOpenWirelessEffects={onOpenWirelessEffects}
      />,
    );
    return { onOpenWirelessEffects, onOpenDevicePage };
  }

  const openMenuOf = (index: number) => fireEvent.click(screen.getAllByRole('button', { name: 'lighting.devices.moreActions' })[index]);

  it('opens the device page on that chain from a card the engine streams to', () => {
    const { onOpenWirelessEffects, onOpenDevicePage } = renderChains(new Map([['lianli-wireless:AA', 'custom']]));
    openMenuOf(0);
    fireEvent.click(screen.getByText('lighting.devices.menuOpenDevicePage'));
    expect(onOpenWirelessEffects).toHaveBeenCalledWith('AA');
    expect(onOpenDevicePage).not.toHaveBeenCalled();
  });

  it('offers no device page row for a chain without a catalog', () => {
    renderChains(new Map([['lianli-wireless:AA', 'custom']]));
    openMenuOf(1);
    expect(screen.queryByText('lighting.devices.menuOpenDevicePage')).toBeNull();
  });

  it('opens the Lighting tab on that chain from a card playing a built-in effect', () => {
    const { onOpenWirelessEffects, onOpenDevicePage } = renderChains(new Map([['lianli-wireless:BB', 'rainbow']]), ['lianli-wireless:BB']);
    openMenuOf(1);
    fireEvent.click(screen.getByText('lighting.devices.menuOpenDevicePage'));
    expect(onOpenWirelessEffects).toHaveBeenCalledWith('BB');
    expect(onOpenDevicePage).not.toHaveBeenCalled();
  });

  it('names the built-in effect in the badge tooltip', () => {
    renderChains(new Map([['lianli-wireless:BB', 'rainbow']]), ['lianli-wireless:BB']);
    fireEvent.focus(screen.getByText('lighting.devices.hardwareControlBadge'));
    expect(screen.getByRole('tooltip').textContent).toBe('lighting.devices.firmwareEffectTooltipLink:{"effect":"devices.lianliEffect.rainbow"}');
  });

  it('falls back to the generic tooltip for a mode the catalog does not list', () => {
    renderChains(new Map([['lianli-wireless:BB', null]]), ['lianli-wireless:BB']);
    fireEvent.focus(screen.getByText('lighting.devices.hardwareControlBadge'));
    expect(screen.getByRole('tooltip').textContent).toBe('lighting.devices.firmwareTooltipLink');
  });

  const badgeButton = () => screen.getByText('lighting.devices.hardwareControlBadge').closest('button') as HTMLElement;

  it('opens the same device page destination from the badge without the click reaching the card', () => {
    const { onOpenWirelessEffects, onOpenDevicePage } = renderChains(new Map([['lianli-wireless:BB', 'rainbow']]), ['lianli-wireless:BB']);
    const reachedBody = vi.fn();
    document.body.addEventListener('click', reachedBody);
    try {
      // Control: a click on the card name does bubble up to the body, so the spy can fail.
      fireEvent.click(screen.getByText('Chain BB'));
      expect(reachedBody).toHaveBeenCalledTimes(1);
      reachedBody.mockClear();
      fireEvent.click(badgeButton());
    } finally {
      document.body.removeEventListener('click', reachedBody);
    }
    expect(onOpenWirelessEffects).toHaveBeenCalledWith('BB');
    expect(onOpenDevicePage).not.toHaveBeenCalled();
    expect(reachedBody).not.toHaveBeenCalled();
  });

  it('exposes the badge as a focusable button whose keys stay off the card', () => {
    renderChains(new Map([['lianli-wireless:BB', 'rainbow']]), ['lianli-wireless:BB']);
    const button = badgeButton();
    expect(button.tagName).toBe('BUTTON');
    expect(button.tabIndex).toBe(0);
    const reachedBody = vi.fn();
    document.body.addEventListener('keydown', reachedBody);
    try {
      fireEvent.keyDown(button, { key: 'Enter' });
      fireEvent.keyDown(button, { key: ' ' });
    } finally {
      document.body.removeEventListener('keydown', reachedBody);
    }
    expect(reachedBody).not.toHaveBeenCalled();
  });

  it('keeps the badge a plain label without a device page destination', () => {
    renderChains(new Map(), ['lianli-wireless:BB'], false);
    expect(screen.getByText('lighting.devices.hardwareControlBadge')).toBeTruthy();
    expect(screen.getByText('lighting.devices.hardwareControlBadge').closest('button')).toBeNull();
  });

  it('keeps the original tooltip wording on a plain label badge', () => {
    renderChains(new Map(), ['lianli-wireless:BB'], false);
    fireEvent.focus(screen.getByText('lighting.devices.hardwareControlBadge'));
    expect(screen.getByRole('tooltip').textContent).toBe('lighting.devices.firmwareTooltip');
  });
});

describe('DevicePanel Nexus Control on several devices', () => {
  const off = { controlled: false };
  const mixed = [device('d1', 'Strip one', off), device('k70', 'Keyboard', { ...off, lightingStopsVolumeDial: true })];

  function renderMixed(list: LightingDevice[], extra: Partial<Parameters<typeof DevicePanel>[0]>) {
    const onSetControlled = vi.fn();
    const onToggleControlled = vi.fn();
    render(
      <DevicePanel
        devices={list}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={onToggleControlled}
        onSetControlled={onSetControlled}
        lightingOff={false}
        onOpenSettings={() => {}}
        onGroupsChange={() => {}}
        {...extra}
      />,
    );
    return { onSetControlled, onToggleControlled };
  }
  const choose = (name: string, item: string | RegExp) => {
    fireEvent.contextMenu(screen.getByText(name));
    fireEvent.click(screen.getByRole('button', { name: item }));
  };

  it('turns a group on without the keyboard held off for its volume dial', () => {
    const { onSetControlled } = renderMixed(mixed, { groups: [{ id: 'g1', name: 'Desk', members: ['d1', 'k70'] }] });
    choose('Desk', 'lighting.devices.menuControlOn');
    expect(onSetControlled.mock.calls).toEqual([['d1', true]]);
  });

  it('turns a group off with every member', () => {
    const { onSetControlled } = renderMixed(mixed.map(d => ({ ...d, controlled: true })), { groups: [{ id: 'g1', name: 'Desk', members: ['d1', 'k70'] }] });
    choose('Desk', 'lighting.devices.menuControlOff');
    expect(onSetControlled.mock.calls).toEqual([['d1', false], ['k70', false]]);
  });

  it('turns a selection on without that keyboard, which its own card still turns on', () => {
    const { onSetControlled } = renderMixed(mixed, { selectedIds: new Set(['d1', 'k70']) });
    choose('Strip one', /menuControlOn/);
    expect(onSetControlled.mock.calls).toEqual([['d1', true]]);
  });

  it('leaves that keyboard off when a search hides it from the stack being turned on', () => {
    const { onSetControlled } = renderMixed([mixed[0]], { allDevices: mixed, stacks: [{ id: 'l1', name: '', members: ['d1', 'k70'] }], onStacksChange: () => {} });
    choose('Strip one', 'lighting.devices.menuControlOn');
    expect(onSetControlled.mock.calls).toEqual([['d1', true]]);
  });

  it('opens a folded group holding only that keyboard before turning it on', () => {
    const { onSetControlled } = renderMixed([mixed[1]], { groups: [{ id: 'g1', name: 'Desk', members: ['k70'] }] });
    if (screen.queryByText('Keyboard')) fireEvent.click(screen.getByText('Desk'));
    expect(screen.queryByText('Keyboard')).toBeNull();
    choose('Desk', 'lighting.devices.menuControlOn');
    expect(onSetControlled).not.toHaveBeenCalled();
    expect(screen.getByText('Keyboard')).toBeInTheDocument();
    choose('Desk', 'lighting.devices.menuControlOn');
    expect(onSetControlled.mock.calls).toEqual([['k70', true]]);
  });

  it('turns that keyboard on from its own card', () => {
    const { onToggleControlled } = renderMixed(mixed, {});
    choose('Keyboard', 'lighting.devices.menuControlOn');
    expect(onToggleControlled).toHaveBeenCalledWith('k70');
  });
});

describe('DevicePanel paused animation notice', () => {
  const rail = (pausedAnimationIds: ReadonlySet<string>) =>
    render(
      <DevicePanel
        devices={devices}
        pausedAnimationIds={pausedAnimationIds}
        selectedIds={new Set()}
        onSetSelection={() => {}}
        onTogglePower={() => {}}
        onSetPower={() => {}}
        onToggleControlled={() => {}}
        onSetControlled={() => {}}
        lightingOff={false}
        onOpenSettings={() => {}}
        groups={[{ id: 'g1', name: 'Desk', members: ['d2'] }]}
      />,
    );

  it('marks the paused card, grouped or not', () => {
    rail(new Set(['d2']));
    expect(screen.getAllByLabelText('lighting.devices.staticOnlyPaused')).toHaveLength(1);
  });

  it('marks no card when none is paused', () => {
    rail(new Set());
    expect(screen.queryByLabelText('lighting.devices.staticOnlyPaused')).toBeNull();
  });
});
