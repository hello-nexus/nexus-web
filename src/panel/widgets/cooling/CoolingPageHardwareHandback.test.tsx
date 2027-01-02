import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';
import type { ServiceState } from '../../../types/service';
import { CoolingPage } from './CoolingPage';
import { allowSlowAsyncUtils } from '../../../__tests__/slowAsyncUtils';
import { releaseFanAuto, saveCurves } from '../../../api/cooling';
import { setNp50FirmwareControl } from '../../../api/np50';

allowSlowAsyncUtils();

// Rendered outside I18nProvider, so t() falls back to raw keys.

vi.mock('../../../hooks/useSystemSpecs', () => ({
  useSystemSpecs: () => ({ specs: { motherboard: 'ROG STRIX Z790-E' } }),
}));

vi.mock('../../../api/cooling', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../api/cooling')>();
  const fan = (id: string, name: string, rpm: number, device?: [string, string]) => ({
    id, name, dutyPercent: 40, rpm, mode: 'Curve',
    classification: 'Controllable', calibrated: true, controlled: true,
    deviceId: device?.[0] ?? null,
    deviceName: device?.[1] ?? null,
  });
  const HUB: [string, string] = ['np50:AABB', 'HYTE NP50'];
  const ids = ['fan-a', 'fan-b', 'fan-c', 'fan-hub-1', 'fan-hub-2'];
  return {
    ...original,
    fetchFanChannels: vi.fn(async () => ({
      channels: [
        fan('fan-a', 'Fan A', 1100),
        fan('fan-b', 'Fan B', 1200),
        fan('fan-c', 'Fan C', 1300),
        fan('fan-hub-1', 'Port 1', 1400, HUB),
        fan('fan-hub-2', 'Port 2', 1500, HUB),
      ],
      groups: [],
    })),
    fetchTemperatureSources: vi.fn(async () => ({
      sources: [{ id: 'cpu-package', name: 'CPU Package', category: 'CPU', value: 52 }],
    })),
    fetchCurves: vi.fn(async () => ({
      globalSpeedModifier: 1,
      curves: [{
        id: 'curve-1', name: 'My Curve', type: 'Graph',
        input: { id: 'cpu-package', type: 'Temperature', device: '' },
        outputs: ids.map(id => ({ id, type: 'Fan' })),
        flat: null, linear: null,
        graph: { responseTime: 1.5, speedModifier: 1, points: [{ temp: 30, speed: 25 }, { temp: 90, speed: 100 }] },
        mixed: null, preset: null, isDefault: null,
      }],
    })),
    fetchProfiles: vi.fn(async () => ({ profiles: [], active: 'custom' })),
    fetchCalibrationResults: vi.fn(async () => ({ results: [] })),
    fetchCoolingPresets: vi.fn(async () => ({ presets: [], activeId: null })),
    applyProfile: vi.fn(async () => undefined),
    saveCurves: vi.fn(async () => undefined),
    saveFanGroups: vi.fn(async () => undefined),
    releaseFanAuto: vi.fn(async () => undefined),
  };
});

vi.mock('../../../api/np50', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../api/np50')>()),
  getNp50ConnectionState: vi.fn(async () => null),
  setNp50FirmwareControl: vi.fn(async () => undefined),
  setNp50LiveCoolingMode: vi.fn(async () => undefined),
}));

const serviceState = { cooling: { calibrating: false } } as unknown as ServiceState;

function renderAdvanced(selected: string[]) {
  localStorage.setItem('nexus_settings', JSON.stringify({
    general: { coolingDashboardMode: 'advanced', lightingDashboardMode: 'advanced' },
  }));
  localStorage.setItem('nexus.cooling.selectedFans', JSON.stringify(selected));
  return render(
    <UiSettingsProvider>
      <CoolingPage serviceOnline serviceState={serviceState} />
    </UiSettingsProvider>,
  );
}

const savedOutputs = () => vi.mocked(saveCurves).mock.calls[0][0].curves.flatMap(c => c.outputs.map(o => o.id));

async function pickMode(fanName: string, option: string) {
  // The nearest ancestor holding a mode menu is that fan's card.
  let card: HTMLElement | null = await screen.findByText(fanName);
  while (card && !card.querySelector('button[aria-label="cooling.card.mode"]')) card = card.parentElement;
  fireEvent.click(card!.querySelector<HTMLElement>('button[aria-label="cooling.card.mode"]')!);
  fireEvent.click(screen.getByRole('option', { name: option }));
}

describe('CoolingPage multi-fan hand-back', () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });

  it('hands every selected fan back to hardware control in one curve save', async () => {
    renderAdvanced(['fan-a', 'fan-b', 'fan-c']);
    await pickMode('Fan A', 'cooling.card.bios');

    await waitFor(() => expect(saveCurves).toHaveBeenCalled());
    expect(vi.mocked(releaseFanAuto).mock.calls.map(c => c[0]).sort()).toEqual(['fan-a', 'fan-b', 'fan-c']);
    expect(saveCurves).toHaveBeenCalledTimes(1);
    expect(savedOutputs()).toEqual(['fan-hub-1', 'fan-hub-2']);
  });

  it('hands a hub back to firmware once for several of its fans', async () => {
    renderAdvanced(['fan-hub-1', 'fan-hub-2']);
    await pickMode('Port 1', 'cooling.card.firmware');

    await waitFor(() => expect(setNp50FirmwareControl).toHaveBeenCalled());
    expect(setNp50FirmwareControl).toHaveBeenCalledTimes(1);
    expect(vi.mocked(releaseFanAuto).mock.calls.map(c => c[0]).sort()).toEqual(['fan-hub-1', 'fan-hub-2']);
    expect(saveCurves).toHaveBeenCalledTimes(1);
    expect(savedOutputs()).toEqual(['fan-a', 'fan-b', 'fan-c']);
  });
});
