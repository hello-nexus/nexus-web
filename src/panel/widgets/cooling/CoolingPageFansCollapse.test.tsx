import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';
import type { ServiceState } from '../../../types/service';
import { CoolingPage } from './CoolingPage';
import { requestSearchScroll } from '../../../search/scroll';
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

describe('CoolingPage Fans column collapse', () => {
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

  it('opens a collapsed Fans column when a jump targets a fan group', async () => {
    renderAdvanced();
    await screen.findByRole('button', { name: /cooling\.label\.fan, \d+/ });
    act(() => { requestSearchScroll(['cooling-group:lianli']); });
    await waitFor(() => expect(localStorage.getItem('nexus.cooling.fansCollapsed')).toBe('false'));
  });

  it('a square opens the column with only that fan selected', async () => {
    localStorage.setItem('nexus.cooling.selectedFans', JSON.stringify(['fan-dead']));
    renderAdvanced();
    fireEvent.click(await screen.findByRole('button', { name: /^CPU Fan/ }));
    await waitFor(() => expect(localStorage.getItem('nexus.cooling.fansCollapsed')).toBe('false'));
    expect(JSON.parse(localStorage.getItem('nexus.cooling.selectedFans')!)).toEqual(['fan-cpu']);
  });

  it('the one header toggle swaps between select all and select none', async () => {
    renderAdvanced(false);
    fireEvent.click(await screen.findByRole('button', { name: 'lighting.pane.selectAllControlled' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('nexus.cooling.selectedFans')!).length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: 'lighting.pane.selectAllControlled' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'lightingOnboarding.selectNone' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('nexus.cooling.selectedFans')!)).toEqual([]));
    expect(await screen.findByRole('button', { name: 'lighting.pane.selectAllControlled' })).toBeTruthy();
  });

  it('folds every fan group from one header button and opens them all again', async () => {
    renderAdvanced(false);
    fireEvent.click(await screen.findByRole('button', { name: 'lighting.pane.collapseGroups' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('cooling.collapsedFanGroups')!).length).toBeGreaterThan(0));
    fireEvent.click(await screen.findByRole('button', { name: 'lighting.pane.expandGroups' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('cooling.collapsedFanGroups')!)).toEqual([]));
    expect(await screen.findByRole('button', { name: 'lighting.pane.collapseGroups' })).toBeTruthy();
  });
});
