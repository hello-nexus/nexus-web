import { useRef, type CSSProperties } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeviceListItem } from '../../../hooks/useDevices';
import type { OnboardingHint } from '../../../hooks/useOnboardingHint';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

let hint: OnboardingHint;
vi.mock('../../../hooks/useOnboardingHint', () => ({
  useOnboardingHint: () => hint,
}));

let devices: DeviceListItem[] = [];
vi.mock('../../../hooks/useDevices', () => ({
  useDevices: () => ({ devices, loaded: true }),
}));

let flagged: boolean | undefined = true;
const fetchStatus = vi.fn(() => Promise.resolve({ completed: true, dismissedHints: [], lianLiAvailableNotice: flagged }));
vi.mock('../../../api/onboarding', () => ({
  fetchOnboardingStatus: () => fetchStatus(),
}));

import { LianLiAvailableBanner } from './LianLiAvailableBanner';

const GRID_ROOT_STYLE = { '--panel-cell-size': '90px', '--panel-gap': '8px' } as CSSProperties;
const onOpenDevices = vi.fn();

function Harness() {
  const hostRef = useRef<HTMLDivElement>(null);
  return (
    <>
      <LianLiAvailableBanner gridHostRef={hostRef} onOpenDevices={onOpenDevices} />
      <div ref={hostRef}><div style={GRID_ROOT_STYLE} /></div>
    </>
  );
}

function device(id: string, overrides: Partial<DeviceListItem> = {}): DeviceListItem {
  return { id, name: id, category: 'hub', connected: true, firmwareVersion: '', supportsNexusControl: true, nexusControlEnabled: false, ...overrides };
}

beforeEach(() => {
  vi.clearAllMocks();
  hint = { dismissed: false, dismiss: vi.fn() };
  devices = [device('lianli-wireless')];
  flagged = true;
});

describe('LianLiAvailableBanner', () => {
  it('offers a connected Lian Li device the migration kept off and opens Devices, closing for good', async () => {
    render(<Harness />);
    expect(await screen.findByText('dashboard.banner.lianLi.title')).toBeInTheDocument();
    expect(screen.getByText('dashboard.banner.lianLi.body')).toBeInTheDocument();

    fireEvent.click(screen.getByText('dashboard.banner.lianLi.open'));

    expect(hint.dismiss).toHaveBeenCalledTimes(1);
    expect(onOpenDevices).toHaveBeenCalledTimes(1);
  });

  it('closes for good on X without opening Devices', async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'dashboard.banner.dismiss' }));
    expect(hint.dismiss).toHaveBeenCalledTimes(1);
    expect(onOpenDevices).not.toHaveBeenCalled();
  });

  it('stays hidden once dismissed and never asks the service', () => {
    hint = { dismissed: true, dismiss: vi.fn() };
    render(<Harness />);
    expect(screen.queryByText('dashboard.banner.lianLi.title')).toBeNull();
    expect(fetchStatus).not.toHaveBeenCalled();
  });

  it('appears once a Lian Li device is plugged in after the upgrade', async () => {
    devices = [device('cnvs')];
    const { rerender } = render(<Harness />);
    await waitFor(() => expect(fetchStatus).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByText('dashboard.banner.lianLi.title')).toBeNull();

    devices = [device('cnvs'), device('lianli-wireless')];
    rerender(<Harness />);

    expect(await screen.findByText('dashboard.banner.lianLi.title')).toBeInTheDocument();
  });

  it.each([
    ['the service did not flag the install', () => { flagged = false; }],
    ['a service that predates the flag', () => { flagged = undefined; }],
    ['no Lian Li device', () => { devices = [device('cnvs')]; }],
    ['the Lian Li device is disconnected', () => { devices = [device('lianli', { connected: false })]; }],
    ['every Lian Li device is already on', () => { devices = [device('lianli', { nexusControlEnabled: true })]; }],
  ])('stays hidden when %s', async (_label, arrange) => {
    arrange();
    render(<Harness />);
    await waitFor(() => expect(fetchStatus).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByText('dashboard.banner.lianLi.title')).toBeNull();
  });
});
