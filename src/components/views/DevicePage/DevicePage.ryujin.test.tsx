import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DevicePage } from './DevicePage';
import type { UnifiedDevice } from '../../../hooks/useUnifiedDevices';

const unifiedState: { unified: UnifiedDevice[] } = { unified: [] };
vi.mock('../../../hooks/useUnifiedDevices', () => ({
  useUnifiedDevices: () => ({ unified: unifiedState.unified, controlDevice: vi.fn(), turnedOffMonitorKeys: new Set<string>() }),
}));

vi.mock('../../common/Toast/Toast', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

const t = (key: string) => key;
vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t }),
}));

const mockGet = vi.fn();
vi.mock('../../../api/asus-ryujin-extreme', () => ({
  getRyujinDisplay: () => mockGet(),
  setRyujinDisplay: vi.fn(),
  uploadRyujinMedia: vi.fn(),
  canUploadRyujinMedia: () => true,
  RYUJIN_MIN_BRIGHTNESS: 10,
  RYUJIN_MAX_BRIGHTNESS: 100,
  RYUJIN_NO_COOLER: 'noCooler',
}));

function makeRyujinDevice(key: string, shortName: string): UnifiedDevice {
  return {
    key,
    shortName,
    curatedId: 'asus-ryujin-extreme',
    connected: true,
    controlEnabled: true,
  } as UnifiedDevice;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockResolvedValue(null);
});

describe('DevicePage Ryujin initialModel routing', () => {
  it('routes ROG Ryujin III Extreme with brightness, rotation, and hardware monitor mode', async () => {
    unifiedState.unified = [makeRyujinDevice('asus-ryujin-extreme:1bcb', 'ASUS ROG Ryujin III Extreme')];
    await act(async () => {
      render(<DevicePage deviceKey="asus-ryujin-extreme:1bcb" serviceOnline connectionState="online" />);
    });
    expect(screen.getByRole('slider', { name: /brightnessAria/ })).toBeInTheDocument();
    expect(screen.getAllByRole('radio', { name: /rotationDegrees/ })).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeMonitor' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeDefault' })).toBeNull();
  });

  it('routes ROG Ryujin III White Edition with brightness and stored-only modes', async () => {
    unifiedState.unified = [makeRyujinDevice('asus-ryujin-extreme:1ada', 'ASUS ROG Ryujin III White Edition')];
    await act(async () => {
      render(<DevicePage deviceKey="asus-ryujin-extreme:1ada" serviceOnline connectionState="online" />);
    });
    expect(screen.getByRole('slider', { name: /brightnessAria/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeDefault' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeMonitor' })).toBeNull();
    expect(screen.queryByRole('radio', { name: /rotationDegrees/ })).toBeNull();
  });

  it('routes ROG Ryujin II to the cooling-only view with no display controls', async () => {
    unifiedState.unified = [makeRyujinDevice('asus-ryujin-extreme:1988', 'ASUS ROG Ryujin II')];
    await act(async () => {
      render(<DevicePage deviceKey="asus-ryujin-extreme:1988" serviceOnline connectionState="online" />);
    });
    expect(screen.getByText('devices.coolingPage.speedHint')).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: /brightnessAria/ })).toBeNull();
    expect(screen.queryByRole('radio', { name: /screenMode/ })).toBeNull();
  });

  it('routes ROG STRIX LC III LCD with brightness, 0/90/180/270 rotation, and stored-only modes', async () => {
    unifiedState.unified = [makeRyujinDevice('asus-ryujin-extreme:1b4f', 'ASUS ROG STRIX LC III LCD')];
    await act(async () => {
      render(<DevicePage deviceKey="asus-ryujin-extreme:1b4f" serviceOnline connectionState="online" />);
    });
    expect(screen.getByRole('slider', { name: /brightnessAria/ })).toBeInTheDocument();
    expect(screen.getAllByRole('radio', { name: /rotationDegrees/ })).toHaveLength(4);
    expect(screen.getByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeDefault' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeMonitor' })).toBeNull();
  });
});
