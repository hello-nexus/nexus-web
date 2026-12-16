import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DevicePage } from './DevicePage';
import { setDeviceControl } from '../../../api/devices';
import type { UnifiedDevice } from '../../../hooks/useUnifiedDevices';
import type { MsiMysticLightLighting } from '../../../api/msi-mystic-light';

const h = vi.hoisted(() => ({
  unified: [] as UnifiedDevice[],
  getLighting: vi.fn(),
  postService: vi.fn(),
}));

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('../../../api/service', () => ({
  fetchService: (...args: unknown[]) => h.getLighting(...args),
  putService: vi.fn(),
  postService: (...args: unknown[]) => h.postService(...args),
}));

vi.mock('../../../hooks/useUnifiedDevices', () => ({
  useUnifiedDevices: () => ({
    unified: h.unified,
    controlDevice: (id: string, enabled: boolean) => setDeviceControl(id, enabled),
    turnedOffMonitorKeys: new Set(),
  }),
  controlGateIsPanel: () => false,
  claimsKey: () => false,
}));

vi.mock('../../../hooks/useConflictApps', () => ({
  useConflictApps: () => ({ conflicts: [], ready: true }),
}));

vi.mock('../../../hooks/useUiSettings', () => ({
  useUiSettings: () => ({ settings: { updateChannel: 'production' } }),
  useSidebarHiddenDevices: () => ({ hidden: [], setHidden: vi.fn() }),
  useUnitPrefs: () => ({ numberFormat: 'western' }),
}));

vi.mock('../../common/Toast/Toast', () => ({
  useToast: () => ({ push: vi.fn() }),
  useToastSafe: () => ({ push: vi.fn() }),
}));

function makeMsiDevice(): UnifiedDevice {
  return {
    key: 'curated-msi-mystic-light',
    shortName: 'MSI Mystic Light',
    name: 'MSI Mystic Light',
    subtitle: 'motherboard',
    category: 'motherboard',
    iconSrc: '/assets/devices/motherboard.svg',
    connected: true,
    kind: 'curated',
    curatedId: 'msi-mystic-light',
    navigable: true,
    nexusControlEnabled: false,
    supportsNexusControl: false,
    experimental: false,
    requiresBeta: false,
    bus: 'usb',
  };
}

function makeLighting(nexusControl: boolean): MsiMysticLightLighting {
  return {
    connected: true,
    nexusControl,
    effect: 'wave',
    colors: ['#ff0000', '#ff6400'],
    speed: 1,
    brightness: 5,
    rainbow: false,
    direction: 0,
    effects: [
      { id: 'off', colors: 0, hasSpeed: false, hasBrightness: false, hasRainbow: false, hasDirection: false },
      { id: 'wave', colors: 0, hasSpeed: true, hasBrightness: true, hasRainbow: false, hasDirection: false },
    ],
  };
}

beforeEach(() => {
  h.unified = [makeMsiDevice()];
  h.getLighting.mockReset();
  h.postService.mockReset();
  h.postService.mockResolvedValue([]);
});

describe('DevicePage MSI Mystic Light routing', () => {
  it('renders the full MSI Mystic Light page and drives POST /devices/control from its Nexus Control toggle', async () => {
    h.getLighting
      .mockResolvedValueOnce(makeLighting(false))
      .mockResolvedValueOnce(makeLighting(true));

    await act(async () => {
      render(<DevicePage deviceKey="curated-msi-mystic-light" serviceOnline />);
    });

    expect(h.getLighting).toHaveBeenCalledWith('/devices/msi-mystic-light/lighting');
    const toggle = screen.getByRole('switch', { name: 'devices.lightingPage.use' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' })).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(toggle);
    });

    expect(h.postService).toHaveBeenCalledWith('/devices/control', {
      id: 'msi-mystic-light',
      enabled: true,
    });
    expect(screen.getByRole('switch', { name: 'devices.lightingPage.use' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' })).toBeDisabled();
  });
});
