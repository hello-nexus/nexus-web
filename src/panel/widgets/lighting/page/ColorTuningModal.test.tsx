import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { LightingDevice } from '../../../../api/lighting';
import { ColorTuningModal } from './ColorTuningModal';

const fetchAdjust = vi.hoisted(() => vi.fn());
const setAdjust = vi.hoisted(() => vi.fn());
const setBrightness = vi.hoisted(() => vi.fn());

vi.mock('../../../../api/lighting', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../api/lighting')>()),
  fetchLightingColorAdjust: fetchAdjust,
  setLightingColorAdjust: setAdjust,
  setLightingDeviceBrightness: setBrightness,
}));

// The master-brightness cap is its own fetch; the modal only reads it to draw
// a marker, so a fixed value keeps these cases about the tuning controls.
vi.mock('./useGlobalBrightness', () => ({ useGlobalBrightness: () => 1 }));

// The schedule binding and the multiplier switch are controllable per case.
const schedule = vi.hoisted(() => ({
  binding: null as null | Record<string, unknown>,
  multiplier: false,
}));
vi.mock('../../../../hooks/useLightingScheduleBinding', () => ({
  useLightingScheduleBinding: () => ({ binding: schedule.binding, modal: null }),
}));
vi.mock('../../../../hooks/useMasterScalesDevices', () => ({
  useMasterScalesDevices: () => ({ on: schedule.multiplier, save: vi.fn() }),
}));

const binding = (capPercent: number | null) => ({
  scheduleOn: true, follows: true, onFollowsChange: vi.fn(), onTurnOn: vi.fn(), onEdit: vi.fn(),
  statusAt: () => null, capPercent,
});
const caret = () => document.querySelector('[class*="markerCaret"]');

function device(id: string, name: string, brightness = 100): LightingDevice {
  return {
    id, name, ledsOn: true, brightness, ledCount: 8,
    canvasX: 0, canvasY: 0, canvasW: 80, canvasH: 40, canvasRotation: 0,
  } as LightingDevice;
}

const DEVICES = [device('a', 'Strip A'), device('b', 'Strip B', 60)];

async function renderModal(deviceIds: string[] = ['a']) {
  const onClose = vi.fn();
  await act(async () => {
    render(<ColorTuningModal devices={DEVICES} deviceIds={deviceIds} onClose={onClose} />);
  });
  return { onClose };
}

// t() falls through to the key with no locale bundle loaded, so the
// queries address controls by their translation key.
const sliderFor = (name: string) => screen.getByRole('slider', { name });

describe('ColorTuningModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    schedule.binding = null;
    schedule.multiplier = false;
    fetchAdjust.mockResolvedValue({ adjustments: {} });
    setAdjust.mockResolvedValue(null);
    setBrightness.mockResolvedValue(null);
  });

  it('writes one patch for every scoped device, carrying only the moved control', async () => {
    await renderModal(['a', 'b']);

    fireEvent.change(sliderFor('lighting.colorTuning.red'), { target: { value: '120' } });

    expect(setAdjust).toHaveBeenCalled();
    const [ids, patch] = setAdjust.mock.calls.at(-1)!;
    expect(ids).toEqual(['a', 'b']);
    expect(patch.red).toBeCloseTo(1.2);
    // The untouched controls are absent, so the service leaves them alone -
    // sending them would flatten values the scoped devices disagree on.
    expect(Object.keys(patch)).toEqual(['red']);
  });

  it('leaves the other mixed controls mixed when one is moved', async () => {
    fetchAdjust.mockResolvedValue({
      adjustments: {
        a: { red: 1.4, green: 1, blue: 1, temperature: 0, saturation: 1.6 },
      },
    });
    await renderModal(['a', 'b']);
    // Red, saturation and brightness all differ across the scope.
    expect(screen.getAllByText('lighting.colorTuning.mixed')).toHaveLength(3);

    fireEvent.change(sliderFor('lighting.colorTuning.red'), { target: { value: '90' } });

    // Only Red settled; saturation and brightness still disagree.
    expect(screen.getAllByText('lighting.colorTuning.mixed')).toHaveLength(2);
    expect(Object.keys(setAdjust.mock.calls.at(-1)![1])).toEqual(['red']);
  });

  it('flags a control the scoped devices disagree on, and clears it once moved', async () => {
    fetchAdjust.mockResolvedValue({
      adjustments: {
        a: { red: 1.4, green: 1, blue: 1, temperature: 0, saturation: 1 },
      },
    });
    await renderModal(['a', 'b']);

    // Red differs (1.4 vs the neutral 1); nothing else does, so exactly one
    // control is marked - brightness differs too (100 vs 60), so two.
    expect(screen.getAllByText('lighting.colorTuning.mixed')).toHaveLength(2);
    // The slider sits at the average of the two, not at either device's value.
    expect(sliderFor('lighting.colorTuning.red')).toHaveValue('120');

    fireEvent.change(sliderFor('lighting.colorTuning.red'), { target: { value: '90' } });
    expect(screen.getAllByText('lighting.colorTuning.mixed')).toHaveLength(1);
  });

  it('names the devices it is about to change, and writes to exactly those', async () => {
    await renderModal(['a', 'b']);

    expect(screen.getByText('Strip A, Strip B')).toBeTruthy();

    fireEvent.change(sliderFor('lighting.colorTuning.blue'), { target: { value: '80' } });
    expect(setAdjust.mock.calls.at(-1)![0]).toEqual(['a', 'b']);
  });

  it('ignores a scoped id that is no longer in the device list', async () => {
    await renderModal(['a', 'gone']);

    expect(screen.getByText('Strip A')).toBeTruthy();

    fireEvent.change(sliderFor('lighting.colorTuning.red'), { target: { value: '110' } });
    expect(setAdjust.mock.calls.at(-1)![0]).toEqual(['a']);
  });

  it('sends brightness on the same one-call write as the trims', async () => {
    await renderModal(['a', 'b']);

    fireEvent.change(sliderFor('lighting.devices.brightness'), { target: { value: '40' } });

    const [ids, patch] = setAdjust.mock.calls.at(-1)!;
    expect(ids).toEqual(['a', 'b']);
    expect(patch).toEqual({ brightness: 40 });
    // No fan-out to the per-device brightness route.
    expect(setBrightness).not.toHaveBeenCalled();
  });

  it('reset returns the scope to neutral', async () => {
    fetchAdjust.mockResolvedValue({
      adjustments: { a: { red: 1.4, green: 0.6, blue: 1, temperature: 0.5, saturation: 1.8 } },
    });
    await renderModal(['a']);

    fireEvent.click(screen.getByRole('button', { name: 'lighting.colorTuning.reset' }));

    expect(setAdjust.mock.calls.at(-1)![1]).toEqual({
      red: 1, green: 1, blue: 1, temperature: 0, saturation: 1, colorOrder: 'RGB', brightness: 100,
    });
  });

  it('sends only colorOrder when the dropdown changes', async () => {
    await renderModal(['a', 'b']);

    fireEvent.click(screen.getByRole('button', { name: 'lighting.colorTuning.colorOrder' }));
    fireEvent.click(screen.getByRole('option', { name: 'GRB' }));

    const [ids, patch] = setAdjust.mock.calls.at(-1)!;
    expect(ids).toEqual(['a', 'b']);
    expect(patch).toEqual({ colorOrder: 'GRB' });
  });

  it('shows Mixed when the scoped devices disagree on color order', async () => {
    fetchAdjust.mockResolvedValue({
      adjustments: { a: { red: 1, green: 1, blue: 1, temperature: 0, saturation: 1, colorOrder: 'BGR' } },
    });
    await renderModal(['a', 'b']);

    const trigger = screen.getByRole('button', { name: 'lighting.colorTuning.colorOrder' });
    expect(trigger.textContent).toContain('lighting.colorTuning.mixed');
  });

  it('shows the stored order when the scope agrees', async () => {
    fetchAdjust.mockResolvedValue({
      adjustments: { a: { red: 1, green: 1, blue: 1, temperature: 0, saturation: 1, colorOrder: 'BGR' } },
    });
    await renderModal(['a']);

    const trigger = screen.getByRole('button', { name: 'lighting.colorTuning.colorOrder' });
    expect(trigger.textContent).toContain('BGR');
  });

  it('shows the schedule sun and cap marker on the brightness slider while lighting follows', async () => {
    schedule.binding = binding(40);
    await renderModal(['a']);
    expect(screen.getByRole('button', { name: 'lighting.schedule.marker.title' })).toBeInTheDocument();
    expect(caret()).not.toBeNull();
  });

  it('shows the sun but no cap marker when the schedule is off or lighting does not follow', async () => {
    schedule.binding = binding(null);
    await renderModal(['a']);
    expect(screen.getByRole('button', { name: 'lighting.schedule.marker.title' })).toBeInTheDocument();
    expect(caret()).toBeNull();
  });

  it('draws no schedule cap in brightness multiplier mode, where the schedule scales rather than caps', async () => {
    schedule.binding = binding(40);
    schedule.multiplier = true;
    await renderModal(['a']);
    expect(screen.getByRole('button', { name: 'lighting.schedule.marker.title' })).toBeInTheDocument();
    expect(caret()).toBeNull();
  });

  it('has no sun before the schedule has loaded', async () => {
    await renderModal(['a']);
    expect(screen.queryByRole('button', { name: 'lighting.schedule.marker.title' })).toBeNull();
  });
});

describe('ColorTuningModal history hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    schedule.binding = null;
    schedule.multiplier = false;
    fetchAdjust.mockResolvedValue({ adjustments: {} });
    setAdjust.mockResolvedValue(null);
  });

  it('reports every scoped device as it was, before the control it is about to change', async () => {
    let seen: Record<string, unknown> = {};
    const onEditStart = vi.fn((before: () => Record<string, unknown>) => { seen = before(); });
    await act(async () => {
      render(<ColorTuningModal devices={DEVICES} deviceIds={['a', 'b']} onClose={vi.fn()} onEditStart={onEditStart} />);
    });
    fireEvent.change(sliderFor('lighting.devices.brightness'), { target: { value: '40' } });
    expect(onEditStart).toHaveBeenCalledTimes(1);
    expect(onEditStart.mock.calls[0][1]).toBe('brightness');
    expect(seen).toMatchObject({ a: { brightness: 100, red: 1 }, b: { brightness: 60 } });
  });
});

