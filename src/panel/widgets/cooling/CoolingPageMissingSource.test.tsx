import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CoolingPage } from './CoolingPage';
import type { ServiceState } from '../../../hooks/useServiceState';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';

// Rendered outside I18nProvider, so t() falls back to raw keys.

const wireCurve = (preset: string, sourceId: string) => ({
  id: `preset-${preset}`, name: preset, type: 'Graph', preset,
  input: { id: sourceId, type: 'Temperature', device: 'CPU' }, outputs: [],
  graph: { responseTime: 2, speedModifier: 1, points: [{ temp: 40, speed: 30 }, { temp: 80, speed: 90 }] },
});

vi.mock('../../../api/cooling', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../api/cooling')>();
  return {
    ...original,
    fetchFanChannels: vi.fn(async () => ({
      channels: [
        {
          id: 'fan-cpu', name: 'CPU Fan', dutyPercent: 42, rpm: 1180, mode: 'Manual',
          classification: 'Controllable', calibrated: true,
        },
        {
          id: 'fan-rear', name: 'Rear Fan', dutyPercent: 30, rpm: 900, mode: 'Auto',
          classification: 'Controllable', calibrated: true, pinned: true, controlled: false,
        },
      ],
    })),
    fetchTemperatureSources: vi.fn(async () => ({
      sources: [{ id: 'cpu-package', name: 'CPU Package', category: 'CPU', value: 52 }],
    })),
    fetchCurves: vi.fn(async () => ({
      globalSpeedModifier: 1,
      curves: [
        wireCurve('silent', 'cpu-package'),
        wireCurve('balanced', '/intelcpu/0/temperature/18'),
        wireCurve('turbo', 'cpu-package'),
      ],
    })),
    fetchProfiles: vi.fn(async () => ({ profiles: [], active: 'balanced' })),
    fetchCalibrationResults: vi.fn(async () => ({ results: [] })),
    startCalibration: vi.fn(async () => ({ error: false })),
    applyProfile: vi.fn(async () => undefined),
    saveCurves: vi.fn(async () => undefined),
    releaseFanAuto: vi.fn(async () => undefined),
    renameFan: vi.fn(async () => undefined),
    setFanSpeed: vi.fn(async () => undefined),
    setFanPin: vi.fn(async () => undefined),
    setFanControlled: vi.fn(async () => undefined),
  };
});

import { allowSlowAsyncUtils } from '../../../__tests__/slowAsyncUtils';

allowSlowAsyncUtils();

const serviceState = { cooling: { calibrating: false } } as unknown as ServiceState;

function renderPage() {
  return render(
    <UiSettingsProvider>
      <CoolingPage serviceOnline serviceState={serviceState} />
    </UiSettingsProvider>,
  );
}

const warningIn = (el: HTMLElement) => el.querySelector('[aria-label="monitoring.sensorMissing"]');

describe('CoolingPage modes whose curve source is missing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('marks the simple-mode tile of a broken preset, and only that one', async () => {
    renderPage();
    const balanced = screen.getByRole('button', { name: /cooling\.mode\.balanced\b/ });
    await waitFor(() => expect(warningIn(balanced)).not.toBeNull());
    expect(balanced.className).toMatch(/simplePresetTileMissing/);
    for (const key of ['silent', 'turbo']) {
      const tile = screen.getByRole('button', { name: new RegExp(`cooling\\.mode\\.${key}\\b`) });
      expect(warningIn(tile)).toBeNull();
      expect(tile.className).not.toMatch(/simplePresetTileMissing/);
    }
  });

  it('marks the broken preset in the advanced mode tabs', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab'));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /uiMode\.advancedMode/ }));
    const tab = await screen.findByRole('tab', { name: /cooling\.mode\.balanced/ });
    await waitFor(() => expect(warningIn(tab)).not.toBeNull());
    expect(warningIn(screen.getByRole('tab', { name: /cooling\.mode\.silent/ }))).toBeNull();
    expect(warningIn(screen.getByRole('tab', { name: /cooling\.mode\.custom/ }))).toBeNull();
    const chip = screen.getByRole('button', { name: /^balanced monitoring\.sensorMissing$/ });
    expect(chip.className).toMatch(/curveBtnMissing/);
    expect(screen.getByRole('button', { name: /^silent$/ }).className).not.toMatch(/curveBtnMissing/);
  });
});
