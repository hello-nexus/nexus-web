import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';
import type { ServiceState } from '../../../types/service';
import { CoolingPage } from './CoolingPage';
import { requestSearchScroll } from '../../../search/scroll';
import { MOTHERBOARD_BLOCK_ID } from './page/deviceGroupName';
import { allowSlowAsyncUtils } from '../../../__tests__/slowAsyncUtils';

allowSlowAsyncUtils();

// Rendered outside I18nProvider, so t() falls back to raw keys.

vi.mock('../../../api/cooling', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../api/cooling')>();
  return {
    ...original,
    fetchFanChannels: vi.fn(async () => ({
      channels: [
        {
          id: 'fan-cpu', name: 'CPU Fan', dutyPercent: 42, rpm: 1180, mode: 'Manual',
          classification: 'Controllable', calibrated: true, controlled: true,
        },
        // The motherboard or a vendor app owns this one.
        {
          id: 'fan-vendor', name: 'Vendor Fan', dutyPercent: 30, rpm: 900, mode: 'Auto',
          classification: 'Controllable', calibrated: true, controlled: false,
        },
        // Fixed: a row click cannot select it.
        {
          id: 'fan-fixed', name: 'Fixed Fan', dutyPercent: 100, rpm: 2000, mode: 'Auto',
          classification: 'Fixed', calibrated: true, controlled: true,
        },
        // Reports no speed: stays a normal card, and hides on the same switch.
        {
          id: 'fan-dead', name: 'Dead Fan', dutyPercent: 0, rpm: 0, mode: 'Auto',
          classification: 'Unresponsive', calibrated: true, controlled: true,
        },
      ],
    })),
    fetchTemperatureSources: vi.fn(async () => ({
      sources: [{ id: 'cpu-package', name: 'CPU Package', category: 'CPU', value: 52 }],
    })),
    fetchCurves: vi.fn(async () => ({ globalSpeedModifier: 1, curves: [] })),
    fetchProfiles: vi.fn(async () => ({ profiles: [], active: 'custom' })),
    fetchCalibrationResults: vi.fn(async () => ({ results: [] })),
    applyProfile: vi.fn(async () => undefined),
    saveCurves: vi.fn(async () => undefined),
    setFanControlled: vi.fn(async () => undefined),
    fetchCoolingPresets: vi.fn(async () => ({ presets: [], activeId: null })),
  };
});

const serviceState = { cooling: { calibrating: false } } as unknown as ServiceState;

function renderAdvanced(collapsed = true) {
  localStorage.setItem('nexus.cooling.fansCollapsed', String(collapsed));
  localStorage.setItem('nexus_settings', JSON.stringify({
    general: { coolingDashboardMode: 'advanced', lightingDashboardMode: 'advanced' },
  }));
  return render(
    <UiSettingsProvider>
      <CoolingPage serviceOnline serviceState={serviceState} />
    </UiSettingsProvider>,
  );
}

// A full CoolingPage render is slow when the suite runs in parallel.
const SLOW = 20000;

describe('CoolingPage Fans column collapse', () => {
  // A jump request replays to pages that mount for a few seconds; an anchor that matches nothing ends it.
  afterEach(() => { requestSearchScroll(['__reset__']); localStorage.clear(); });

  it('expands from the strip and puts focus on the Fans title button', async () => {
    renderAdvanced();
    const strip = await screen.findByRole('button', { name: /cooling\.label\.fan, \d+/ });
    expect(strip.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(strip);
    expect(localStorage.getItem('nexus.cooling.fansCollapsed')).toBe('false');
    const title = await screen.findByRole('button', { name: 'cooling.label.fan' });
    expect(title.getAttribute('aria-expanded')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it('a square opens the column with only that fan selected', async () => {
    localStorage.setItem('nexus.cooling.selectedFans', JSON.stringify(['fan-dead']));
    renderAdvanced();
    fireEvent.click(await screen.findByRole('button', { name: /^CPU Fan \(\d+%\)$/ }));
    await waitFor(() => expect(localStorage.getItem('nexus.cooling.fansCollapsed')).toBe('false'));
    expect(JSON.parse(localStorage.getItem('nexus.cooling.selectedFans')!)).toEqual(['fan-cpu']);
  }, SLOW);

  it('the one header toggle swaps between select all and select none', async () => {
    renderAdvanced(false);
    fireEvent.click(await screen.findByRole('button', { name: 'lighting.pane.selectAllControlled' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('nexus.cooling.selectedFans')!).length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: 'lighting.pane.selectAllControlled' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'lightingOnboarding.selectNone' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('nexus.cooling.selectedFans')!)).toEqual([]));
    expect(await screen.findByRole('button', { name: 'lighting.pane.selectAllControlled' })).toBeTruthy();
  }, SLOW);

  it('folds every fan group from one header button and opens them all again', async () => {
    renderAdvanced(false);
    fireEvent.click(await screen.findByRole('button', { name: 'lighting.pane.collapseGroups' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('cooling.collapsedFanGroups')!).length).toBeGreaterThan(0));
    fireEvent.click(await screen.findByRole('button', { name: 'lighting.pane.expandGroups' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('cooling.collapsedFanGroups')!)).toEqual([]));
    expect(await screen.findByRole('button', { name: 'lighting.pane.collapseGroups' })).toBeTruthy();
  }, SLOW);

  it('a square for a fan a row click cannot select opens the column and leaves the selection alone', async () => {
    localStorage.setItem('nexus.cooling.selectedFans', JSON.stringify(['fan-cpu']));
    renderAdvanced();
    fireEvent.click(await screen.findByRole('button', { name: /^Fixed Fan \(\d+%\)$/ }));
    await waitFor(() => expect(localStorage.getItem('nexus.cooling.fansCollapsed')).toBe('false'));
    expect(JSON.parse(localStorage.getItem('nexus.cooling.selectedFans')!)).toEqual(['fan-cpu']);
  }, SLOW);

  it('a square opens only the group holding its fan', async () => {
    localStorage.setItem('cooling.collapsedFanGroups', JSON.stringify([MOTHERBOARD_BLOCK_ID, 'other']));
    renderAdvanced();
    fireEvent.click(await screen.findByRole('button', { name: /^CPU Fan \(\d+%\)$/ }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('cooling.collapsedFanGroups')!)).toEqual(['other']));
  }, SLOW);

  it('hands focus to the column title after a keyboard press', async () => {
    renderAdvanced();
    fireEvent.click(await screen.findByRole('button', { name: /^CPU Fan \(\d+%\)$/ }));
    const title = await screen.findByRole('button', { name: 'cooling.label.fan' });
    await waitFor(() => expect(document.activeElement).toBe(title));
  }, SLOW);

  it('leaves focus alone after a pointer press on a square', async () => {
    renderAdvanced();
    fireEvent.click(await screen.findByRole('button', { name: /^CPU Fan \(\d+%\)$/ }), { detail: 1 });
    await screen.findByRole('button', { name: 'cooling.label.fan' });
    expect(document.activeElement).toBe(document.body);
  }, SLOW);

  it('hides the group button while a search is active', async () => {
    renderAdvanced(false);
    await screen.findByRole('button', { name: 'lighting.pane.collapseGroups' });
    fireEvent.click(screen.getByRole('button', { name: 'cooling.fan.search' }));
    fireEvent.change(await screen.findByPlaceholderText('cooling.fan.searchPlaceholder'), { target: { value: 'CPU' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'lighting.pane.collapseGroups' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'lighting.pane.expandGroups' })).toBeNull();
  }, SLOW);

  // Last: a jump request is replayed to any page that mounts within a few seconds, which would open the column in the next test.
  it('opens a collapsed Fans column when a jump targets a fan group', async () => {
    renderAdvanced();
    await screen.findByRole('button', { name: /cooling\.label\.fan, \d+/ });
    act(() => { requestSearchScroll(['cooling-group:lianli']); });
    await waitFor(() => expect(localStorage.getItem('nexus.cooling.fansCollapsed')).toBe('false'));
  });
});
