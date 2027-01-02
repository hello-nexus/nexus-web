import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LightingDevice } from '../../../api/lighting';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../components/common/Toast/Toast', () => ({ useToast: () => ({ push: vi.fn() }) }));
vi.mock('../../../hooks/useConflictApps', () => ({ useConflictApps: () => ({ conflicts: [], ready: true }) }));
vi.mock('../../../hooks/useUsbDevices', () => ({
  useUsbDevices: () => ({ devices: [], loading: false, refresh: vi.fn() }),
}));
vi.mock('../../../hooks/useUnifiedDevices', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../hooks/useUnifiedDevices')>()),
  useUnifiedDevices: () => ({ unified: [], controlDevice: vi.fn() }),
}));

const flags = { lighting: true };
vi.mock('../../../hooks/useUiSettings', () => ({
  useFeatureFlags: () => ({ lighting: flags.lighting, cooling: true, monitoring: true, diagnostics: true }),
}));

let cards: LightingDevice[] = [];
let rgbRunning = true;
const setControlled = vi.fn(() => Promise.resolve({}));
vi.mock('../../../api/lighting', () => ({
  fetchLightingDevices: () => Promise.resolve({ isInit: true, devices: cards, rgbRunning }),
  setLightingDeviceControlled: (...a: unknown[]) => setControlled(...(a as [])),
}));

let zoneDevices: unknown[] = [];
vi.mock('../../../api/openRgbZones', () => ({
  fetchOpenRgbZones: () => Promise.resolve({ error: false, msg: '', devices: zoneDevices }),
  setOpenRgbZoneSize: vi.fn(() => Promise.resolve({ error: false, msg: '' })),
}));

vi.mock('../../../components/common/FixLightingModal/FixLightingModal', () => ({
  FixLightingModal: ({ open, deviceName }: { open: boolean; deviceName?: string }) =>
    (open ? <div data-testid="fix-lighting" data-device={deviceName ?? ''} /> : null),
}));

import { DevicesPage } from './DevicesPage';

const card = (over: Partial<LightingDevice>) => ({ id: 'c', name: 'Board', ledsOn: true, ledCount: 1, ...over }) as LightingDevice;

function renderPage(onOpenLighting = vi.fn()) {
  render(<DevicesPage serviceOnline onDeviceSelect={vi.fn()} onOpenLighting={onOpenLighting} />);
  return onOpenLighting;
}

describe('DevicesPage OpenRGB section', () => {
  beforeEach(() => {
    flags.lighting = true;
    rgbRunning = true;
    cards = [];
    zoneDevices = [];
    setControlled.mockClear();
  });

  it('lists one row per device and sets every card when toggled', async () => {
    cards = [card({ id: 'a1', deviceId: 'openrgb-d', name: 'Board - H1' }), card({ id: 'a2', deviceId: 'openrgb-d', name: 'Board - H2' })];
    renderPage();
    expect(await screen.findByText('Board')).toBeTruthy();
    expect(screen.queryByText('devices.openrgb.lightingOff')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'devices.nexusControl' }));
    await vi.waitFor(() => expect(setControlled).toHaveBeenCalledTimes(2));
    expect(setControlled).toHaveBeenCalledWith('a1', false);
    expect(setControlled).toHaveBeenCalledWith('a2', false);
  });

  it('notes on the row of a keyboard whose lighting stops its volume dial, and on no other row', async () => {
    cards = [
      card({ id: 'k', deviceId: 'openrgb-k', name: 'K70 Core SE', controlled: false, lightingStopsVolumeDial: true }),
      card({ id: 'a1', deviceId: 'openrgb-d', name: 'Board' }),
    ];
    renderPage();
    const note = await screen.findByRole('img', { name: 'lighting.devices.volumeDialOff' });
    expect(note.closest('[class*="card"]')?.textContent).toContain('K70 Core SE');
  });

  it('turns that keyboard on with the notice shown, and any other row without it', async () => {
    cards = [
      card({ id: 'k', deviceId: 'openrgb-k', name: 'K70 Core SE', controlled: false, lightingStopsVolumeDial: true }),
      card({ id: 'a1', deviceId: 'openrgb-d', name: 'Board', controlled: false }),
    ];
    renderPage();
    const toggleOf = (name: string) => within(screen.getByText(name).closest('[class*="card"]') as HTMLElement).getByRole('switch', { name: 'devices.nexusControl' });
    await screen.findByText('K70 Core SE');
    fireEvent.click(toggleOf('K70 Core SE'));
    await vi.waitFor(() => expect(setControlled.mock.calls).toContainEqual(['k', true, true]));
    fireEvent.click(toggleOf('Board'));
    await vi.waitFor(() => expect(setControlled.mock.calls).toContainEqual(['a1', true]));
  });

  it('dims the identity of a card whose Nexus Control is off, not its switch', async () => {
    cards = [card({ id: 'a1', deviceId: 'openrgb-d', name: 'Board', controlled: false })];
    renderPage();
    const toggle = await screen.findByRole('switch', { name: 'devices.nexusControl' });
    const row = screen.getByText('Board').closest('[class*="card"]') as HTMLElement;
    expect(row.className).toContain('controlOff');
    expect(toggle.closest('[class*="controlGroup"]')!.className).not.toContain('controlOff');
  });

  it('hides the section when lighting is on and nothing is detected', async () => {
    renderPage();
    await screen.findByText('devices.available.missingNotice');
    expect(screen.queryByText('devices.section.openrgb')).toBeNull();
  });

  it('shows the notice with a link to Lighting when the daemon is down', async () => {
    rgbRunning = false;
    const open = renderPage();
    expect(await screen.findByText('devices.openrgb.lightingOff')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'devices.openrgb.openLighting' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(setControlled).not.toHaveBeenCalled();
  });

  it('lists no rows while OpenRGB is off, even when the list holds snapshots', async () => {
    rgbRunning = false;
    cards = [card({ id: 'openrgb-s-1', deviceId: 'openrgb-s-1', name: 'M65 PRO', controlled: false })];
    renderPage();
    expect(await screen.findByText('devices.openrgb.lightingOff')).toBeTruthy();
    expect(screen.queryByText('M65 PRO')).toBeNull();
  });

  it('shows the notice when the Lighting feature is off', async () => {
    flags.lighting = false;
    renderPage();
    expect(await screen.findByText('devices.openrgb.lightingOff')).toBeTruthy();
  });

  it('prompts for the LED count of an unsized header under the device card', async () => {
    cards = [card({ id: 'a1', deviceId: 'openrgb-d', name: 'Commander Core', ledCount: 0 })];
    zoneDevices = [{
      deviceId: 'openrgb-d', name: 'Commander Core',
      zones: [{ index: 1, name: 'Fan 1', ledCount: 0, ledsMin: 0, ledsMax: 34, resizable: true, needsSize: true }],
    }];
    renderPage();
    expect(await screen.findByText('devices.openrgb.zoneSizePrompt')).toBeTruthy();
    expect(screen.getByText('Fan 1')).toBeTruthy();
  });

  describe('not-responding chip', () => {
    const chip = 'lighting.writeHealth.badge. lighting.writeHealth.tooltip';

    it('shows for a failing controlled card and opens Fix lighting naming the device', async () => {
      cards = [card({ id: 'a1', deviceId: 'openrgb-d', name: 'MSI GPU', writeHealth: 'failing' })];
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: chip }));
      expect(screen.getByTestId('fix-lighting').getAttribute('data-device')).toBe('MSI GPU');
    });

    it('is absent when healthy', async () => {
      cards = [card({ id: 'a1', deviceId: 'openrgb-d', name: 'MSI GPU' })];
      renderPage();
      await screen.findByText('MSI GPU');
      expect(screen.queryByRole('button', { name: chip })).toBeNull();
    });

    it('is absent while Nexus Control is off for the card', async () => {
      cards = [card({ id: 'a1', deviceId: 'openrgb-d', name: 'MSI GPU', writeHealth: 'failing', controlled: false })];
      renderPage();
      await screen.findByText('MSI GPU');
      expect(screen.queryByRole('button', { name: chip })).toBeNull();
    });
  });
});
