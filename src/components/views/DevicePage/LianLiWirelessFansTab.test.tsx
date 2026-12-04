import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LianLiWirelessFansTab, lianLiWirelessDeviceAnchor, totalFanCount } from './LianLiWirelessFansTab';
import { requestSearchScroll, useSearchAnchorScroller } from '../../../search/scroll';
import type { LianLiWirelessState } from '../../../api/lianli-wireless';

/* eslint-disable @typescript-eslint/no-explicit-any */

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars ? `${key}:${JSON.stringify(vars)}` : key,
  }),
}));

const mockBindLianLiWirelessFan = vi.fn();
const mockUnbindLianLiWirelessFan = vi.fn();
const mockIdentifyLianLiWirelessFan = vi.fn();
const mockSetLianLiWirelessLockBound = vi.fn();

vi.mock('../../../api/lianli-wireless', () => ({
  bindLianLiWirelessFan: (...args: any[]) => mockBindLianLiWirelessFan(...args),
  unbindLianLiWirelessFan: (...args: any[]) => mockUnbindLianLiWirelessFan(...args),
  identifyLianLiWirelessFan: (...args: any[]) => mockIdentifyLianLiWirelessFan(...args),
  setLianLiWirelessLockBound: (...args: any[]) => mockSetLianLiWirelessLockBound(...args),
}));

const mockFetchFanChannels = vi.fn();
const mockSetFanSpeed = vi.fn();
const mockReleaseFanAuto = vi.fn();
const mockRenameFan = vi.fn();

vi.mock('../../../api/cooling', () => ({
  fetchFanChannels: (...args: any[]) => mockFetchFanChannels(...args),
  setFanSpeed: (...args: any[]) => mockSetFanSpeed(...args),
  releaseFanAuto: (...args: any[]) => mockReleaseFanAuto(...args),
  renameFan: (...args: any[]) => mockRenameFan(...args),
}));

const boundFan = {
  mac: '998D1DE566E1',
  masterMac: '8A0EEF6232DC',
  boundToUs: true,
  channel: 8,
  slot: 1,
  devType: 0,
  fanType: 24,
  fanCount: 2,
  rpm: [1918, 1905, 0, 0],
  pwm: [45, 6, 0, 0],
};

const wirelessState: LianLiWirelessState = {
  isConnected: true,
  masterMac: '8A0EEF6232DC',
  channel: 8,
  txFirmwareVersion: 16,
  lockBoundDevices: false,
  fans: [boundFan],
};

const channelsFixture = [
  { id: 'lianli-wireless:998D1DE566E1:port0', name: 'Wireless Fan 1', dutyPercent: 45, rpm: 1918, mode: 'Manual', deviceId: 'lianli-wireless:998D1DE566E1', deviceName: 'Lian Li Wireless Fan' },
  { id: 'lianli-wireless:998D1DE566E1:port1', name: 'Wireless Fan 2', dutyPercent: 6, rpm: 1905, mode: 'Auto', deviceId: 'lianli-wireless:998D1DE566E1', deviceName: 'Lian Li Wireless Fan' },
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mockFetchFanChannels.mockResolvedValue({ channels: channelsFixture });
  mockRenameFan.mockResolvedValue({ error: false });
  mockSetFanSpeed.mockResolvedValue({ error: false });
  mockReleaseFanAuto.mockResolvedValue({ error: false });
  mockBindLianLiWirelessFan.mockResolvedValue(true);
  mockUnbindLianLiWirelessFan.mockResolvedValue(true);
  mockIdentifyLianLiWirelessFan.mockResolvedValue(true);
  mockSetLianLiWirelessLockBound.mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

async function renderTab(state: LianLiWirelessState | null = wirelessState) {
  const refresh = vi.fn().mockResolvedValue(undefined);
  await act(async () => {
    render(<LianLiWirelessFansTab state={state} refresh={refresh} />);
  });
  return refresh;
}

describe('LianLiWirelessFansTab rename', () => {
  const openMenu = () => fireEvent.click(screen.getByRole('button', { name: /cooling\.fan\.groupActions/ }));

  it('renames inline from the overflow menu, under the chain device id the cooling page uses', async () => {
    await renderTab();
    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'cooling.fan.rename' }));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '  Top rad  ' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(mockRenameFan).toHaveBeenCalledWith('lianli-wireless:998D1DE566E1', 'Top rad');
  });

  it('shows the name already set on the cooling page and offers Reset name', async () => {
    mockFetchFanChannels.mockResolvedValue({
      channels: channelsFixture.map(c => ({ ...c, deviceName: 'Rear stack', originalDeviceName: 'Lian Li Wireless Fan' })),
    });
    await renderTab();
    expect(screen.getByText('Rear stack')).toBeInTheDocument();
    openMenu();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'cooling.fan.resetName' })); });
    expect(mockRenameFan).toHaveBeenCalledWith('lianli-wireless:998D1DE566E1', '');
  });

  it('offers no Reset name on an unnamed chain', async () => {
    await renderTab();
    openMenu();
    expect(screen.queryByRole('button', { name: 'cooling.fan.resetName' })).not.toBeInTheDocument();
  });

  it('says so when the service refuses the rename', async () => {
    mockRenameFan.mockResolvedValue({ error: true, msg: 'no' });
    await renderTab();
    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'cooling.fan.rename' }));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'X' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(screen.getByText('devices.lianli-wireless.renameFailed')).toBeInTheDocument();
  });

  it('offers no rename for a chain the cooling page does not list', async () => {
    mockFetchFanChannels.mockResolvedValue({ channels: [] });
    await renderTab();
    expect(screen.queryByRole('button', { name: /cooling\.fan\.groupActions/ })).not.toBeInTheDocument();
  });

  it('keeps the shown names when a later read fails', async () => {
    mockFetchFanChannels.mockResolvedValue({
      channels: channelsFixture.map(c => ({ ...c, deviceName: 'Rear stack', originalDeviceName: 'Lian Li Wireless Fan' })),
    });
    const refresh = vi.fn().mockResolvedValue(undefined);
    let view!: ReturnType<typeof render>;
    await act(async () => { view = render(<LianLiWirelessFansTab state={wirelessState} refresh={refresh} />); });
    expect(screen.getByText('Rear stack')).toBeInTheDocument();

    // A new chain changes the set the tab reads names for; that read fails.
    mockFetchFanChannels.mockResolvedValue(null);
    const next = { ...wirelessState, fans: [boundFan, { ...boundFan, mac: '112233445566', boundToUs: false }] };
    await act(async () => { view.rerender(<LianLiWirelessFansTab state={next} refresh={refresh} />); });
    expect(mockFetchFanChannels).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Rear stack')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cooling\.fan\.groupActions/ })).toBeInTheDocument();
  });
});

describe('LianLiWirelessFansTab', () => {
  it('renders bind/unbind/identify actions for a bound chain, with no speed controls', async () => {
    await renderTab();
    expect(screen.getAllByRole('switch').map(el => el.getAttribute('aria-label')))
      .toEqual(['devices.lianli-wireless.lockBoundDevices']);
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.identify' })).toBeInTheDocument();
    expect(screen.getByText('devices.lianli-wireless.bound - devices.lianli-wireless.slot:{"n":1}')).toBeInTheDocument();
    expect(screen.getByText('devices.lianli-wireless.fanTypeSlv3Lcd')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'devices.lianli-wireless.fanTypeSlv3Lcd' })).not.toBeInTheDocument();
  });

  it('renders the header and bind/identify actions for a chain with fanCount 0, with no port rows', async () => {
    await renderTab({
      ...wirelessState,
      fans: [{
        mac: '112233445566',
        masterMac: '8A0EEF6232DC',
        boundToUs: false,
        channel: 8,
        slot: 2,
        devType: 5,
        fanType: 0,
        fanCount: 0,
        rpm: [0, 0, 0, 0],
        pwm: [0, 0, 0, 0],
      }],
    });
    expect(screen.getByText('devices.lianli-wireless.deviceStrimer')).toBeInTheDocument();
    expect(screen.getByText('devices.lianli-wireless.unbound')).toBeInTheDocument();
    expect(screen.queryByText(/devices\.lianli-wireless\.slot/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.identify' })).toBeInTheDocument();
    expect(screen.getAllByRole('switch').map(el => el.getAttribute('aria-label')))
      .toEqual(['devices.lianli-wireless.lockBoundDevices']);
  });

  describe('lock bound devices toggle', () => {
    const lockSwitch = () => screen.getByRole('switch', { name: 'devices.lianli-wireless.lockBoundDevices' });
    const on = { ...wirelessState, lockBoundDevices: true };
    const off = { ...wirelessState, lockBoundDevices: false };

    function deferred<T>() {
      let resolve: (v: T) => void = () => {};
      const promise = new Promise<T>(r => { resolve = r; });
      return { promise, resolve };
    }

    it('reads on when the service reports true and off when it reports false', async () => {
      await renderTab(on);
      expect(lockSwitch()).toHaveAttribute('aria-checked', 'true');
      cleanup();
      await renderTab(off);
      expect(lockSwitch()).toHaveAttribute('aria-checked', 'false');
    });

    it('hides the toggle and leaves binding enabled when the service omits the field', async () => {
      const unbound = { ...boundFan, mac: 'AABBCCDDEEFF', boundToUs: false };
      await renderTab({ ...wirelessState, lockBoundDevices: undefined, fans: [boundFan, unbound] });
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' })).not.toBeDisabled();
      expect(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })).not.toBeDisabled();
    });

    it('disables bind and unbind and points them at the toggle description while locked', async () => {
      const unbound = { ...boundFan, mac: 'AABBCCDDEEFF', boundToUs: false };
      await renderTab({ ...on, fans: [boundFan, unbound] });
      const hint = document.querySelector('span[hidden]') as HTMLElement;
      expect(hint).toHaveTextContent('devices.lianli-wireless.pairingLockedNote');
      for (const name of ['devices.lianli-wireless.unbind', 'devices.lianli-wireless.bind']) {
        const btn = screen.getByRole('button', { name });
        expect(btn).toBeDisabled();
        expect(btn).toHaveAttribute('aria-describedby', hint.id);
      }
      expect(hint.id).not.toBe('');
    });

    it('says why Bind is disabled with a visible note and a tooltip on the wrapper', async () => {
      const unbound = { ...boundFan, mac: 'AABBCCDDEEFF', boundToUs: false };
      await renderTab({ ...on, fans: [boundFan, unbound] });
      expect(screen.getByRole('status')).toHaveTextContent('devices.lianli-wireless.pairingLockedNote');
      const wrapper = screen.getByRole('button', { name: 'devices.lianli-wireless.bind' }).parentElement as HTMLElement;
      fireEvent.pointerEnter(wrapper);
      await act(async () => { vi.advanceTimersByTime(1000); });
      expect(screen.getByRole('tooltip')).toHaveTextContent('devices.lianli-wireless.pairingLockedNote');
    });

    it('shows no lock note while unlocked or when every device is bound', async () => {
      const unbound = { ...boundFan, mac: 'AABBCCDDEEFF', boundToUs: false };
      await renderTab({ ...off, fans: [boundFan, unbound] });
      expect(screen.queryByText('devices.lianli-wireless.pairingLockedNote')).not.toBeInTheDocument();
      cleanup();
      await renderTab({ ...on, fans: [boundFan] });
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('disables Unbind of a USB-connected unit bound to this radio while locked, like any other bound fan', async () => {
      const wiredBound = { ...boundFan, wiredOwned: false, radioDrivesUsb: true };
      await renderTab({ ...on, fans: [wiredBound] });
      const hint = document.querySelector('span[hidden]') as HTMLElement;
      const btn = screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' });
      expect(btn).toBeDisabled();
      expect(btn).toHaveAttribute('aria-describedby', hint.id);
      cleanup();
      await renderTab({ ...off, fans: [wiredBound] });
      expect(screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' })).not.toBeDisabled();
    });

    it('enables bind and unbind with no description link while unlocked', async () => {
      const unbound = { ...boundFan, mac: 'AABBCCDDEEFF', boundToUs: false };
      await renderTab({ ...off, fans: [boundFan, unbound] });
      for (const name of ['devices.lianli-wireless.unbind', 'devices.lianli-wireless.bind']) {
        const btn = screen.getByRole('button', { name });
        expect(btn).not.toBeDisabled();
        expect(btn).not.toHaveAttribute('aria-describedby');
      }
    });

    it('renders mixed and disabled, with no empty note, before the state loads', async () => {
      await renderTab(null);
      const toggle = screen.getByRole('checkbox', { name: 'devices.lianli-wireless.lockBoundDevices' });
      expect(toggle).toBeDisabled();
      expect(toggle).toHaveAttribute('aria-checked', 'mixed');
      expect(screen.queryByText('devices.lianli-wireless.noDevicesPaired')).not.toBeInTheDocument();
    });

    it('keeps bind and unbind disabled while a lock-off PUT is in flight', async () => {
      const put = deferred<boolean>();
      mockSetLianLiWirelessLockBound.mockReturnValueOnce(put.promise);
      const unbound = { ...boundFan, mac: 'AABBCCDDEEFF', boundToUs: false };
      await renderTab({ ...on, fans: [boundFan, unbound] });
      await act(async () => { fireEvent.click(lockSwitch()); });
      expect(screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })).toBeDisabled();
      await act(async () => { put.resolve(true); });
    });

    it('closes the unbind confirm when the lock turns on', async () => {
      let view: ReturnType<typeof render> | undefined;
      const refresh = vi.fn().mockResolvedValue(undefined);
      await act(async () => { view = render(<LianLiWirelessFansTab state={off} refresh={refresh} />); });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' })); });
      expect(screen.getByText('devices.lianli-wireless.unbindConfirmTitle')).toBeInTheDocument();
      await act(async () => { view!.rerender(<LianLiWirelessFansTab state={on} refresh={refresh} />); });
      expect(screen.queryByText('devices.lianli-wireless.unbindConfirmTitle')).not.toBeInTheDocument();
    });

    it('clears the row pending state and refreshes when bind resolves false', async () => {
      mockBindLianLiWirelessFan.mockResolvedValue(false);
      const refresh = await renderTab({ ...off, fans: [{ ...boundFan, boundToUs: false }] });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })); });
      expect(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })).not.toBeDisabled();
      expect(screen.queryByRole('button', { name: 'devices.lianli-wireless.binding' })).not.toBeInTheDocument();
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('clears the row pending state and refreshes when unbind resolves false', async () => {
      mockUnbindLianLiWirelessFan.mockResolvedValue(false);
      const refresh = await renderTab(off);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' })); });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.unbindConfirmLabel' })); });
      expect(screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' })).not.toBeDisabled();
      expect(screen.queryByRole('button', { name: 'devices.lianli-wireless.unbinding' })).not.toBeInTheDocument();
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('clears the row pending state and refreshes when bind rejects', async () => {
      mockBindLianLiWirelessFan.mockRejectedValue(new Error('offline'));
      const refresh = await renderTab({ ...off, fans: [{ ...boundFan, boundToUs: false }] });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })); });
      expect(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })).not.toBeDisabled();
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('shows the clicked value and is disabled while saving, then shows the server value after the refresh', async () => {
      const put = deferred<boolean>();
      const reread = deferred<void>();
      mockSetLianLiWirelessLockBound.mockReturnValueOnce(put.promise);
      const refresh = vi.fn().mockReturnValue(reread.promise);
      let view: ReturnType<typeof render> | undefined;
      await act(async () => { view = render(<LianLiWirelessFansTab state={on} refresh={refresh} />); });
      await act(async () => { fireEvent.click(lockSwitch()); });
      expect(mockSetLianLiWirelessLockBound).toHaveBeenCalledWith(false);
      expect(lockSwitch()).toBeDisabled();
      expect(lockSwitch()).toHaveAttribute('aria-checked', 'false');
      await act(async () => { put.resolve(true); });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(lockSwitch()).toBeDisabled();
      await act(async () => {
        view!.rerender(<LianLiWirelessFansTab state={off} refresh={refresh} />);
        reread.resolve();
      });
      expect(lockSwitch()).not.toBeDisabled();
      expect(lockSwitch()).toHaveAttribute('aria-checked', 'false');
    });

    it('shows the server value when it disagrees with the click', async () => {
      let view: ReturnType<typeof render> | undefined;
      const refresh = vi.fn().mockResolvedValue(undefined);
      await act(async () => { view = render(<LianLiWirelessFansTab state={on} refresh={refresh} />); });
      await act(async () => {
        fireEvent.click(lockSwitch());
        view!.rerender(<LianLiWirelessFansTab state={on} refresh={refresh} />);
      });
      expect(lockSwitch()).toBeDisabled();
      await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
      expect(lockSwitch()).not.toBeDisabled();
      expect(lockSwitch()).toHaveAttribute('aria-checked', 'true');
    });

    it('re-enables after the pending window when the refresh rejects', async () => {
      const refresh = vi.fn().mockRejectedValue(new Error('offline'));
      await act(async () => { render(<LianLiWirelessFansTab state={on} refresh={refresh} />); });
      await act(async () => { fireEvent.click(lockSwitch()); });
      expect(refresh).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
      expect(lockSwitch()).not.toBeDisabled();
    });

    it('reverts to the server value when the PUT fails', async () => {
      mockSetLianLiWirelessLockBound.mockResolvedValue(false);
      const refresh = await renderTab(on);
      await act(async () => { fireEvent.click(lockSwitch()); });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(lockSwitch()).not.toBeDisabled();
      expect(lockSwitch()).toHaveAttribute('aria-checked', 'true');
    });

    it('a throwing PUT does not leave the toggle disabled', async () => {
      mockSetLianLiWirelessLockBound.mockRejectedValueOnce(new Error('bad body'));
      const refresh = await renderTab(on);
      await act(async () => { fireEvent.click(lockSwitch()); });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(lockSwitch()).not.toBeDisabled();
      expect(lockSwitch()).toHaveAttribute('aria-checked', 'true');
    });
  });
});

describe('LianLiWirelessFansTab wired', () => {
  const wiredFan = { ...boundFan, masterMac: '', slot: 254, fanType: 51, fanCount: 1, lcdFirmware: '1.2' };

  it('lists a wired unit without bind, unbind or the controller link, and identifies through the given call', async () => {
    const identify = vi.fn().mockResolvedValue(true);
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ isConnected: true, fans: [wiredFan] }} refresh={vi.fn()} wired identify={identify} />);
    });
    expect(screen.getByText('devices.lianli-flex.devicesSection')).toBeInTheDocument();
    // The wired unit gets its own Connection section, with the link status.
    expect(screen.getByText('devices.lianli-wireless.connectionSection')).toBeInTheDocument();
    expect(screen.getByText('devices.lianli-flex.link_ok')).toBeInTheDocument();
    expect(screen.queryByText('devices.lianli-wireless.masterMac')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'devices.lianli-wireless.unbind' })).not.toBeInTheDocument();
    expect(screen.getByText('devices.lianli-flex.connectedByUsb')).toBeInTheDocument();
    // Receiver and screen firmware are separate lines.
    const screenLine = screen.getByText(/devices.lianli-flex.lcdFirmware/);
    expect(screenLine.textContent).not.toMatch(/firmwareVersion/);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.identify' })); });
    expect(identify).toHaveBeenCalledWith(wiredFan.mac);
    expect(mockIdentifyLianLiWirelessFan).not.toHaveBeenCalled();
  });

  it('marks a unit bound to a wireless controller', async () => {
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ isConnected: true, fans: [{ ...wiredFan, boundToUs: false, receiverBound: true }] }} refresh={vi.fn()} wired />);
    });
    expect(screen.getByText('devices.lianli-flex.boundElsewhere')).toBeInTheDocument();
  });

  it('shows the link status of a busy or missing wired unit', async () => {
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ isConnected: false, linkStatus: 'busy', fans: [] }} refresh={vi.fn()} wired />);
    });
    expect(screen.getByText('devices.lianli-flex.link_busy')).toBeInTheDocument();
  });

  it('re-enables a wired Identify right after the state read when the unit is not identifying', async () => {
    const identify = vi.fn().mockResolvedValue(true);
    const refresh = vi.fn().mockResolvedValue(undefined);
    render(<LianLiWirelessFansTab state={{ isConnected: true, fans: [{ ...wiredFan, identifying: false }] }} refresh={refresh} wired identify={identify} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.identify' })); });
    expect(identify).toHaveBeenCalledWith(wiredFan.mac);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.identify' })).not.toBeDisabled();
  });

  it('keeps a wired Identify pending until the state read, then follows the unit identifying flag', async () => {
    const identify = vi.fn().mockResolvedValue(true);
    let finishRefresh: () => void = () => {};
    const refresh = vi.fn(() => new Promise<void>(resolve => { finishRefresh = resolve; }));
    const view = render(<LianLiWirelessFansTab state={{ isConnected: true, fans: [wiredFan] }} refresh={refresh} wired identify={identify} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.identify' })); });
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'devices.lianli-flex.identifying' })).toBeDisabled();
    view.rerender(<LianLiWirelessFansTab state={{ isConnected: true, fans: [{ ...wiredFan, identifying: true }] }} refresh={refresh} wired identify={identify} />);
    await act(async () => { finishRefresh(); });
    // No fixed timer: the button stays pending for as long as the service reports the flash.
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(screen.getByRole('button', { name: 'devices.lianli-flex.identifying' })).toBeDisabled();
    view.rerender(<LianLiWirelessFansTab state={{ isConnected: true, fans: [{ ...wiredFan, identifying: false }] }} refresh={refresh} wired identify={identify} />);
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.identify' })).not.toBeDisabled();
  });

  it('shows Identify as pending while the service reports the unit identifying', async () => {
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ isConnected: true, fans: [{ ...wiredFan, identifying: true }] }} refresh={vi.fn()} wired />);
    });
    expect(screen.getByRole('button', { name: 'devices.lianli-flex.identifying' })).toBeDisabled();
  });
});

describe('LianLiWirelessFansTab units owned by the wired page', () => {
  const flexFan = { ...boundFan, boundToUs: false, masterMac: '', slot: 254, fanType: 51, fanCount: 1 };

  it('says Connected by USB with a link to the LCD Flex page and offers Bind but no Identify', async () => {
    const open = vi.fn();
    await act(async () => {
      render(<LianLiWirelessFansTab
        state={{ ...wirelessState, fans: [{ ...flexFan, wiredOwned: true }] }}
        refresh={vi.fn()}
        onOpenWiredPage={open}
      />);
    });
    expect(screen.getByText('devices.lianli-flex.connectedByUsb')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'devices.lianli-wireless.identify' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-flex.openWiredPage' }));
    expect(open).toHaveBeenCalled();
  });

  it('binds an unbound USB-connected unit to this radio from its row', async () => {
    mockBindLianLiWirelessFan.mockResolvedValue(true);
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ ...wirelessState, fans: [{ ...flexFan, wiredOwned: true }] }} refresh={vi.fn()} onOpenWiredPage={vi.fn()} />);
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })); });
    expect(mockBindLianLiWirelessFan).toHaveBeenCalledWith(flexFan.mac);
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.binding' })).toBeDisabled();
  });

  it('tells the user why a refused Bind did not take, and clears the pending state', async () => {
    mockBindLianLiWirelessFan.mockResolvedValue('held by a live master');
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ ...wirelessState, fans: [flexFan] }} refresh={vi.fn()} />);
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })); });
    expect(screen.getByRole('alert')).toHaveTextContent('devices.lianli-wireless.bindHeldByMaster');
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })).toBeEnabled();
  });

  it('says unbind, not bind, when an Unbind fails', async () => {
    mockUnbindLianLiWirelessFan.mockResolvedValue(false);
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ ...wirelessState, fans: [boundFan] }} refresh={vi.fn()} />);
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.unbindConfirmLabel' })); });
    expect(screen.getByRole('alert')).toHaveTextContent('devices.lianli-wireless.unbindFailed');
  });

  it('shows a generic message for a refusal without a known reason', async () => {
    mockBindLianLiWirelessFan.mockResolvedValue(false);
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ ...wirelessState, fans: [flexFan] }} refresh={vi.fn()} />);
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })); });
    expect(screen.getByRole('alert')).toHaveTextContent('devices.lianli-wireless.bindFailed');
  });

  it('keeps showing a service-reported unbind as pending, on the still-bound record, after the click', async () => {
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ ...wirelessState, fans: [{ ...boundFan, pending: 'unbinding' }] }} refresh={vi.fn()} />);
    });
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.unbinding' })).toBeDisabled();
  });

  it('shows a service-reported bind as pending on an unbound row', async () => {
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ ...wirelessState, fans: [{ ...flexFan, pending: 'binding' }] }} refresh={vi.fn()} />);
    });
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.binding' })).toBeDisabled();
  });

  it('counts the fans across units, not the units, on the Flex page', async () => {
    const threeFans = { ...flexFan, fanCount: 3 };
    await act(async () => {
      render(<LianLiWirelessFansTab wired state={{ ...wirelessState, fans: [threeFans, { ...threeFans, mac: 'AABBCCDDEEFF', fanCount: 2 }] }} refresh={vi.fn()} />);
    });
    expect(totalFanCount([threeFans, { fanCount: 2 }])).toBe(5);
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('treats a USB-connected unit bound to this radio as an ordinary bound row with the hint, Identify and Unbind', async () => {
    await act(async () => {
      render(<LianLiWirelessFansTab
        state={{ ...wirelessState, fans: [{ ...flexFan, wiredOwned: false, radioDrivesUsb: true, boundToUs: true, slot: 1 }] }}
        refresh={vi.fn()}
        onOpenWiredPage={vi.fn()}
      />);
    });
    expect(screen.getByText('devices.lianli-flex.usbBoundHint')).toBeInTheDocument();
    expect(screen.queryByText('devices.lianli-flex.connectedByUsb')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'devices.lianli-wireless.bind' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.identify' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.unbind' }));
    expect(mockUnbindLianLiWirelessFan).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.unbindConfirmLabel' })); });
    expect(mockUnbindLianLiWirelessFan).toHaveBeenCalledWith(flexFan.mac);
  });

  it('says on the Flex page that a unit bound to this radio is driven by it, with a link to the radio page', async () => {
    const openRadio = vi.fn();
    await act(async () => {
      render(<LianLiWirelessFansTab
        wired
        state={{ ...wirelessState, fans: [{ ...flexFan, boundToUs: false, receiverBound: true, radioBound: true }] }}
        refresh={vi.fn()}
        onOpenRadioPage={openRadio}
      />);
    });
    expect(screen.getByText('devices.lianli-flex.drivenByRadio')).toBeInTheDocument();
    expect(screen.queryByText('devices.lianli-flex.boundElsewhere')).not.toBeInTheDocument();
    expect(screen.getByText('devices.lianli-flex.radioBoundHint')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-flex.openRadioPage' }));
    expect(openRadio).toHaveBeenCalled();
  });

  it('still calls a unit bound to another controller elsewhere on the Flex page', async () => {
    await act(async () => {
      render(<LianLiWirelessFansTab wired state={{ ...wirelessState, fans: [{ ...flexFan, boundToUs: false, receiverBound: true }] }} refresh={vi.fn()} />);
    });
    expect(screen.getByText('devices.lianli-flex.boundElsewhere')).toBeInTheDocument();
    expect(screen.queryByText('devices.lianli-flex.radioBoundHint')).not.toBeInTheDocument();
  });

  it('keeps a wired unit that is not bound to this radio free of actions apart from the page link', async () => {
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ ...wirelessState, fans: [{ ...flexFan, wiredOwned: true }] }} refresh={vi.fn()} onOpenWiredPage={vi.fn()} />);
    });
    expect(screen.queryByText('devices.lianli-flex.usbBoundHint')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'devices.lianli-wireless.unbind' })).not.toBeInTheDocument();
    expect(screen.getByText('devices.lianli-flex.connectedByUsb')).toBeInTheDocument();
  });

  it('still offers Bind for a unit the wired page does not own', async () => {
    await act(async () => {
      render(<LianLiWirelessFansTab state={{ ...wirelessState, fans: [flexFan] }} refresh={vi.fn()} />);
    });
    expect(screen.getByRole('button', { name: 'devices.lianli-wireless.bind' })).toBeInTheDocument();
  });
});

describe('LianLiWirelessFansTab deep link', () => {
  function Harness({ state }: { state: LianLiWirelessState | null }) {
    useSearchAnchorScroller();
    return <LianLiWirelessFansTab state={state} refresh={vi.fn().mockResolvedValue(undefined)} />;
  }
  const unbound = { ...boundFan, mac: 'AABBCCDDEEFF', boundToUs: false, masterMac: '' };
  const rowOf = () => document.querySelector<HTMLElement>(`[data-search-anchor="${lianLiWirelessDeviceAnchor('AABBCCDDEEFF')}"]`);

  it('shines the targeted row once the state loads after the request, then clears it', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { rerender } = render(<Harness state={null} />);
    requestSearchScroll(lianLiWirelessDeviceAnchor('AABBCCDDEEFF'));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(rowOf()).toBeNull();
    rerender(<Harness state={{ ...wirelessState, fans: [boundFan, unbound] }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(rowOf()).toHaveClass('nexus-search-anchor-active');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('.nexus-search-anchor-active')).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(rowOf()).not.toHaveClass('nexus-search-anchor-active');
  });
});
