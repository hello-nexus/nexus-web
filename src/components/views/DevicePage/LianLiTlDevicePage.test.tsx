import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LianLiTlDevicePage } from './LianLiTlDevicePage';

/* eslint-disable @typescript-eslint/no-explicit-any */

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
  }),
}));

const mockState = vi.fn();
const mockGet = vi.fn();
const mockSet = vi.fn();
const mockScreens = vi.fn();
const mockScreenContent = vi.fn();

vi.mock('../../../api/lianli-wireless', () => ({
  getLianLiWirelessMedia: () => Promise.resolve([]),
  setLianLiWirelessScreenSettings: () => Promise.resolve(true),
  setLianLiWirelessScreenContent: () => Promise.resolve(true),
  setLianLiWirelessScreenOrder: () => Promise.resolve(true),
  getLianLiWirelessScreens: () => Promise.resolve([]),
  importLianLiWirelessMedia: () => Promise.resolve(null),
  deleteLianLiWirelessMedia: () => Promise.resolve(true),
  getLianLiAioScreen: () => Promise.resolve(null),
  setLianLiAioScreen: () => Promise.resolve(true),
}));

vi.mock('../../../api/lianli-tl', () => ({
  lianLiTlScreenApi: {
    getScreens: (...args: any[]) => mockScreens(...args),
    setSettings: () => Promise.resolve(true),
    setOrder: () => Promise.resolve(true),
    setContent: (...args: any[]) => mockScreenContent(...args),
  },
  getLianLiTlState: (...args: any[]) => mockState(...args),
  getLianLiTlLighting: (...args: any[]) => mockGet(...args),
  setLianLiTlLighting: (...args: any[]) => mockSet(...args),
}));

const lighting = {
  mode: 'rainbow',
  speed: 2,
  direction: 0,
  brightness: 4,
  scope: 'all',
  colors: [],
  modes: [{ key: 'rainbow', label: 'Rainbow' }],
  maxColors: 4,
  argbSync: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockState.mockResolvedValue({ isConnected: true, fans: [] });
  mockGet.mockResolvedValue(lighting);
  mockSet.mockResolvedValue({ success: true });
  mockScreens.mockResolvedValue([]);
  mockScreenContent.mockResolvedValue(true);
});

describe('LianLiTlDevicePage motherboard ARGB', () => {
  it('turning it on saves the choice and locks the effect controls', async () => {
    await act(async () => {
      render(<LianLiTlDevicePage />);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'devices.motherboardArgb.label' }));
    });

    expect(mockSet).toHaveBeenCalledWith({ argbSync: true });
    expect(screen.getByRole('button', { name: 'devices.lianli-tl.lightingMode' })).toBeDisabled();
  });

  it('says the fans play their own effect and need the cable while it is off', async () => {
    await act(async () => {
      render(<LianLiTlDevicePage />);
    });
    expect(screen.getByText('devices.lianli-tl.argbSyncOffHint')).toBeInTheDocument();
    expect(screen.queryByText('devices.motherboardArgb.hint')).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'devices.motherboardArgb.label' }));
    });
    expect(screen.getByText('devices.motherboardArgb.hint')).toBeInTheDocument();
    expect(screen.queryByText('devices.lianli-tl.argbSyncOffHint')).not.toBeInTheDocument();
  });
});

describe('LianLiTlDevicePage motherboard ARGB header', () => {
  const sources = [{ id: 'openrgb-1', name: 'Header 1' }, { id: 'openrgb-2', name: 'Header 2' }];
  const toggle = () => screen.getByRole('switch', { name: 'devices.motherboardArgb.label' });
  const picker = () => screen.queryByRole('button', { name: 'devices.lianli.argbSyncSource' });
  const renderWith = async (extra: Record<string, unknown>) => {
    mockGet.mockResolvedValue({ ...lighting, argbSyncSources: sources, ...extra });
    await act(async () => { render(<LianLiTlDevicePage />); });
  };

  it('with no header saved, switching on shows the picker and the pick turns sync on', async () => {
    await renderWith({});
    expect(picker()).not.toBeInTheDocument();
    fireEvent.click(toggle());
    expect(picker()).toHaveTextContent('devices.lianli.argbSyncChoose');
    expect(mockSet).not.toHaveBeenCalled();
    fireEvent.click(picker()!);
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: 'Header 2' })); });
    expect(mockSet).toHaveBeenCalledWith({ argbSync: true, argbSyncSource: 'openrgb-2' });
    expect(toggle()).toHaveAttribute('aria-checked', 'true');
  });

  it('with a header saved, switching on sends it along', async () => {
    await renderWith({ argbSyncSource: 'openrgb-1' });
    await act(async () => { fireEvent.click(toggle()); });
    expect(mockSet).toHaveBeenCalledWith({ argbSync: true, argbSyncSource: 'openrgb-1' });
  });

  it('with sync already on and no header saved, the picker is shown to choose one', async () => {
    await renderWith({ argbSync: true });
    expect(picker()).toHaveTextContent('devices.lianli.argbSyncChoose');
  });

  it('changing the header while on saves the new one', async () => {
    await renderWith({ argbSync: true, argbSyncSource: 'openrgb-1' });
    fireEvent.click(picker()!);
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: 'Header 2' })); });
    expect(mockSet).toHaveBeenCalledWith({ argbSync: true, argbSyncSource: 'openrgb-2' });
  });

  it('offers no empty "choose" row, so nothing can save an empty header', async () => {
    await renderWith({ argbSync: true });
    fireEvent.click(picker()!);
    expect(screen.queryByRole('option', { name: 'devices.lianli.argbSyncChoose' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('a refused toggle save reverts the switch', async () => {
    mockSet.mockResolvedValue(null);
    await renderWith({ argbSyncSources: [] });
    await act(async () => { fireEvent.click(toggle()); });
    expect(mockSet).toHaveBeenCalledWith({ argbSync: true });
    expect(toggle()).toHaveAttribute('aria-checked', 'false');
  });

  it('a refused header change reverts the picker to the saved header', async () => {
    mockSet.mockResolvedValue(null);
    await renderWith({ argbSync: true, argbSyncSource: 'openrgb-1' });
    fireEvent.click(picker()!);
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: 'Header 2' })); });
    expect(mockSet).toHaveBeenCalledWith({ argbSync: true, argbSyncSource: 'openrgb-2' });
    expect(picker()).toHaveTextContent('Header 1');
  });

  it('locks the switch and the picker while a save is in flight', async () => {
    let finish: (v: unknown) => void = () => undefined;
    mockSet.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await renderWith({ argbSync: true, argbSyncSource: 'openrgb-1' });
    fireEvent.click(picker()!);
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: 'Header 2' })); });
    expect(toggle()).toBeDisabled();
    expect(picker()).toBeDisabled();
    await act(async () => { finish({ success: true }); });
    expect(toggle()).not.toBeDisabled();
  });

  it('with no listed header it stays a plain switch', async () => {
    await renderWith({ argbSyncSources: [] });
    await act(async () => { fireEvent.click(toggle()); });
    expect(picker()).not.toBeInTheDocument();
    expect(mockSet).toHaveBeenCalledWith({ argbSync: true });
  });
});

describe('LianLiTlDevicePage screens tab', () => {
  const fans = [{ port: 1, fanIndex: 1, rpm: 900, duty: 40 }];
  const tlScreen = {
    serial: 'T1', position: 0, width: 400, height: 400, rotation: 0, label: '#1.2',
    contentType: 'off', nexusPanel: true, panelDeviceId: 'rec-9',
  };

  it('puts Screens last, after Lighting and Cooling', async () => {
    mockState.mockResolvedValue({ isConnected: true, fans });
    mockScreens.mockResolvedValue([tlScreen]);
    await act(async () => { render(<LianLiTlDevicePage />); });

    const names = screen.getAllByRole('tab').map(x => x.textContent);
    expect(names).toEqual(['lighting.title', 'cooling.title', 'devices.lianli-wireless.tab.screen']);
  });

  it('hides the Screens tab when the list is empty', async () => {
    mockState.mockResolvedValue({ isConnected: true, fans });
    await act(async () => { render(<LianLiTlDevicePage />); });

    expect(screen.queryByRole('tab', { name: 'devices.lianli-wireless.tab.screen' })).not.toBeInTheDocument();
  });

  it('lists TL screens without brightness or sleep, and opens the panel entry', async () => {
    const onSectionNavigate = vi.fn();
    mockState.mockResolvedValue({ isConnected: true, fans });
    mockScreens.mockResolvedValue([tlScreen]);
    await act(async () => { render(<LianLiTlDevicePage onSectionNavigate={onSectionNavigate} />); });
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'devices.lianli-wireless.tab.screen' }));
    });

    const group = screen.getByRole('group', { name: 'devices.lianli-wireless.screensAria' });
    expect(within(group).getByRole('button', { name: '#1.2' })).toBeInTheDocument();
    // This screen is in panel mode, so the panel's Orientation owns the rotation.
    expect(screen.queryByText('devices.lianli-wireless.rotationLabel')).not.toBeInTheDocument();
    expect(screen.queryByText('devices.lianli-wireless.brightness')).not.toBeInTheDocument();
    expect(screen.queryByText('devices.lcd.sleepWhenLocked')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'devices.lianli-wireless.openPanel' }));
    expect(onSectionNavigate).toHaveBeenCalledWith('device', { deviceKey: expect.stringContaining('rec-9') });
  });
});
