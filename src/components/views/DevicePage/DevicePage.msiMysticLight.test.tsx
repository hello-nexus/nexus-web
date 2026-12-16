import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DevicePage } from './DevicePage';
import type { UnifiedDevice } from '../../../hooks/useUnifiedDevices';

const h = vi.hoisted(() => ({
  unified: [] as UnifiedDevice[],
  controlDevice: vi.fn(),
}));

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('../../../hooks/useUnifiedDevices', () => ({
  useUnifiedDevices: () => ({ unified: h.unified, controlDevice: h.controlDevice, turnedOffMonitorKeys: new Set() }),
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

vi.mock('./MsiMysticLightDevicePage', () => ({
  MsiMysticLightDevicePage: () => <div data-testid="msi-mystic-light-page">MSI Mystic Light</div>,
}));

function makeMsiDevice(nexusControlEnabled: boolean, supportsNexusControl: boolean): UnifiedDevice {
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
    nexusControlEnabled,
    supportsNexusControl,
    experimental: false,
    requiresBeta: false,
    bus: 'usb',
  };
}

beforeEach(() => {
  h.unified = [];
  h.controlDevice.mockReset();
});

describe('DevicePage MSI Mystic Light routing', () => {
  it.each([
    ['Nexus Control off (supportsNexusControl=false)', false, false],
    ['Nexus Control off (supportsNexusControl=true)', false, true],
    ['Nexus Control on (supportsNexusControl=true)', true, true],
  ])('routes curated-msi-mystic-light to MsiMysticLightDevicePage when %s', (_label, enabled, supports) => {
    h.unified = [makeMsiDevice(enabled, supports)];
    render(<DevicePage deviceKey="curated-msi-mystic-light" serviceOnline />);
    expect(screen.getByTestId('msi-mystic-light-page')).toBeInTheDocument();
  });
});
