import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MsiMysticLightDevicePage } from './MsiMysticLightDevicePage';
import type { MsiMysticLightEffectInfo, MsiMysticLightLighting } from '../../../api/msi-mystic-light';

/* eslint-disable @typescript-eslint/no-explicit-any */

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
  }),
}));

vi.mock('../../../hooks/useUiSettings', () => ({
  useUnitPrefs: () => ({ numberFormat: 'western' }),
}));

const mockGet = vi.fn();
const mockSet = vi.fn();
const mockSetDeviceControl = vi.fn();

vi.mock('../../../api/msi-mystic-light', () => ({
  getMsiMysticLightLighting: (...args: any[]) => mockGet(...args),
  setMsiMysticLightLighting: (...args: any[]) => mockSet(...args),
}));

vi.mock('../../../api/devices', () => ({
  setDeviceControl: (...args: any[]) => mockSetDeviceControl(...args),
}));

const ALL_EFFECTS: MsiMysticLightEffectInfo[] = [
  { id: 'off', colors: 0, hasSpeed: false, hasBrightness: false, hasRainbow: false, hasDirection: false },
  { id: 'wave', colors: 0, hasSpeed: true, hasBrightness: true, hasRainbow: false, hasDirection: false },
  { id: 'steady', colors: 1, hasSpeed: false, hasBrightness: true, hasRainbow: false, hasDirection: false },
  { id: 'flame', colors: 2, hasSpeed: true, hasBrightness: true, hasRainbow: false, hasDirection: false },
  { id: 'lightning', colors: 1, hasSpeed: true, hasBrightness: true, hasRainbow: false, hasDirection: false },
  { id: 'meteor', colors: 1, hasSpeed: true, hasBrightness: true, hasRainbow: true, hasDirection: true },
];

function makeLighting(over: Partial<MsiMysticLightLighting> = {}): MsiMysticLightLighting {
  return {
    connected: true,
    nexusControl: false,
    effect: 'wave',
    colors: ['#ff0000', '#ff6400'],
    speed: 1,
    brightness: 5,
    rainbow: false,
    direction: 0,
    effects: ALL_EFFECTS,
    ...over,
  };
}

let currentState: MsiMysticLightLighting;

beforeEach(() => {
  vi.clearAllMocks();
  currentState = makeLighting();
  mockSet.mockImplementation(async (patch: Record<string, unknown>) => {
    currentState = { ...currentState, ...(patch as Partial<MsiMysticLightLighting>) };
    return currentState;
  });
  mockSetDeviceControl.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('MsiMysticLightDevicePage', () => {
  it('shows disconnected empty state when the board is not connected', async () => {
    mockGet.mockResolvedValue(makeLighting({ connected: false }));
    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    expect(screen.getByText('devices.msiMysticLight.notConnected')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'devices.lightingPage.use' })).not.toBeInTheDocument();
  });

  it('shows board default placeholder and hides effect controls when untouched (effect is null)', async () => {
    mockGet.mockResolvedValue(makeLighting({ effect: null }));
    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' })).toHaveTextContent('devices.msiMysticLight.boardDefault');
    expect(screen.queryByRole('slider', { name: 'devices.msiMysticLight.brightnessAria' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'devices.msiMysticLight.speed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'devices.msiMysticLight.rainbow' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'devices.msiMysticLight.reverseDirection' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('common.hexColor')).not.toBeInTheDocument();
    // Never renders a Save button.
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
  });

  it('filters out any unsupported or host-driven effects from the dropdown (R3)', async () => {
    const withUnsupported = [
      ...ALL_EFFECTS,
      { id: 'breathing' as any, colors: 1, hasSpeed: true, hasBrightness: true, hasRainbow: false, hasDirection: false },
      { id: 'recreation' as any, colors: 1, hasSpeed: true, hasBrightness: true, hasRainbow: true, hasDirection: false },
    ];
    mockGet.mockResolvedValue(makeLighting({ effect: 'wave', effects: withUnsupported }));
    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' }));
    });

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(6);
    expect(options.map(o => o.textContent)).toEqual([
      'devices.msiMysticLight.effect.off',
      'devices.msiMysticLight.effect.wave',
      'devices.msiMysticLight.effect.steady',
      'devices.msiMysticLight.effect.flame',
      'devices.msiMysticLight.effect.lightning',
      'devices.msiMysticLight.effect.meteor',
    ]);
  });

  it('gates controls per effect capability (off, wave, steady, flame, lightning, meteor)', async () => {
    // Wave: speed + brightness, no color, no rainbow toggle, no direction.
    mockGet.mockResolvedValue(makeLighting({ effect: 'wave', speed: 2, brightness: 4 }));
    const { unmount } = render(<MsiMysticLightDevicePage />);
    await act(async () => {});
    expect(screen.getByRole('slider', { name: 'devices.msiMysticLight.brightnessAria' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.speed' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'devices.msiMysticLight.rainbow' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'devices.msiMysticLight.reverseDirection' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('common.hexColor')).not.toBeInTheDocument();
    unmount();

    // Off: no brightness, no speed, no color.
    mockGet.mockResolvedValue(makeLighting({ effect: 'off' }));
    const offRender = render(<MsiMysticLightDevicePage />);
    await act(async () => {});
    expect(screen.queryByRole('slider', { name: 'devices.msiMysticLight.brightnessAria' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'devices.msiMysticLight.speed' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('common.hexColor')).not.toBeInTheDocument();
    offRender.unmount();

    // Flame: 2 colors, speed, brightness, no rainbow/direction.
    mockGet.mockResolvedValue(makeLighting({ effect: 'flame', colors: ['#ff0000', '#ff6400'] }));
    const flameRender = render(<MsiMysticLightDevicePage />);
    await act(async () => {});
    expect(screen.getAllByLabelText('common.hexColor')).toHaveLength(2);
    expect(screen.getByRole('slider', { name: 'devices.msiMysticLight.brightnessAria' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.speed' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'devices.msiMysticLight.rainbow' })).not.toBeInTheDocument();
    flameRender.unmount();

    // Steady: 1 color, brightness, no speed.
    mockGet.mockResolvedValue(makeLighting({ effect: 'steady', colors: ['#00ff00'] }));
    const steadyRender = render(<MsiMysticLightDevicePage />);
    await act(async () => {});
    expect(screen.getAllByLabelText('common.hexColor')).toHaveLength(1);
    expect(screen.getByRole('slider', { name: 'devices.msiMysticLight.brightnessAria' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'devices.msiMysticLight.speed' })).not.toBeInTheDocument();
    steadyRender.unmount();

    // Meteor with rainbow off: 1 color, speed, brightness, rainbow toggle, direction toggle.
    mockGet.mockResolvedValue(makeLighting({ effect: 'meteor', rainbow: false, direction: 1, colors: ['#0000ff'] }));
    const meteorRender = render(<MsiMysticLightDevicePage />);
    await act(async () => {});
    expect(screen.getAllByLabelText('common.hexColor')).toHaveLength(1);
    expect(screen.getByRole('switch', { name: 'devices.msiMysticLight.rainbow' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: 'devices.msiMysticLight.reverseDirection' })).toHaveAttribute('aria-checked', 'true');
    meteorRender.unmount();

    // Meteor with rainbow on: hides color picker.
    mockGet.mockResolvedValue(makeLighting({ effect: 'meteor', rainbow: true, direction: 0 }));
    render(<MsiMysticLightDevicePage />);
    await act(async () => {});
    expect(screen.getByRole('switch', { name: 'devices.msiMysticLight.rainbow' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByLabelText('common.hexColor')).not.toBeInTheDocument();
  });

  it('applies effect, speed, rainbow, and direction immediately via PUT', async () => {
    currentState = makeLighting({ effect: 'meteor', speed: 1, rainbow: false, direction: 0 });
    mockGet.mockResolvedValue(currentState);
    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    // Change speed to Fast (2).
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.msiMysticLight.speed' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'devices.msiMysticLight.speedFast' }));
    });
    expect(mockSet).toHaveBeenCalledWith({ speed: 2 });

    // Toggle rainbow on.
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'devices.msiMysticLight.rainbow' }));
    });
    expect(mockSet).toHaveBeenCalledWith({ rainbow: true });

    // Toggle reverse direction on.
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'devices.msiMysticLight.reverseDirection' }));
    });
    expect(mockSet).toHaveBeenCalledWith({ direction: 1 });
  });

  it('debounces rapid brightness drags and sends 1..5 level mapped from 20..100%', async () => {
    vi.useFakeTimers();
    mockGet.mockResolvedValue(makeLighting({ effect: 'steady', brightness: 5 }));
    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    const slider = screen.getByRole('slider', { name: 'devices.msiMysticLight.brightnessAria' });
    expect(slider).toHaveAttribute('min', '20');
    expect(slider).toHaveAttribute('max', '100');
    expect(slider).toHaveAttribute('step', '20');
    expect(slider).toHaveValue('100');

    // Rapid input changes coalesce into one debounced PUT.
    fireEvent.change(slider, { target: { value: '80' } });
    fireEvent.change(slider, { target: { value: '60' } });
    fireEvent.change(slider, { target: { value: '40' } });
    expect(mockSet).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(mockSet).toHaveBeenCalledWith({ brightness: 2 });
  });

  it('sends a single PUT when editing brightness directly via the editable value', async () => {
    currentState = makeLighting({ effect: 'steady', brightness: 5 });
    mockGet.mockResolvedValue(currentState);
    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    await act(async () => {
      fireEvent.click(screen.getByText('100%'));
    });
    const input = screen.getByRole('spinbutton', { name: 'devices.msiMysticLight.brightnessAria' });
    await act(async () => {
      fireEvent.change(input, { target: { value: '60' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });

    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(mockSet).toHaveBeenCalledWith({ brightness: 3 });
  });

  it('commits 1-color and 2-color picker updates via PUT', async () => {
    currentState = makeLighting({ effect: 'flame', colors: ['#ff0000', '#ff6400'] });
    mockGet.mockResolvedValue(currentState);
    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    const hexInputs = screen.getAllByLabelText('common.hexColor');
    expect(hexInputs).toHaveLength(2);
    await act(async () => {
      fireEvent.change(hexInputs[1], { target: { value: '#00ffaa' } });
      fireEvent.blur(hexInputs[1]);
    });

    expect(mockSet).toHaveBeenCalledWith({ colors: ['#ff0000', '#00ffaa'] });
  });

  it('toggles Nexus Control via controlDevice and disables built-in controls while on', async () => {
    const controlDevice = vi.fn().mockResolvedValue(true);
    mockGet
      .mockResolvedValueOnce(makeLighting({ nexusControl: false, effect: 'steady' }))
      .mockResolvedValueOnce(makeLighting({ nexusControl: true, effect: 'steady' }));

    await act(async () => {
      render(<MsiMysticLightDevicePage controlDevice={controlDevice} />);
    });

    const toggle = screen.getByRole('switch', { name: 'devices.lightingPage.use' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' })).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(toggle);
    });

    expect(controlDevice).toHaveBeenCalledWith('msi-mystic-light', true);
    expect(screen.getByRole('switch', { name: 'devices.lightingPage.use' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' })).toBeDisabled();
  });

  it('shows inline error at the failing control and rolls back Nexus Control on failure', async () => {
    const controlDevice = vi.fn().mockResolvedValue(false);
    mockGet.mockResolvedValue(makeLighting({ nexusControl: false, effect: 'steady' }));
    mockSet.mockResolvedValue(null);

    await act(async () => {
      render(<MsiMysticLightDevicePage controlDevice={controlDevice} />);
    });

    // Nexus Control failure rolls back and renders inline alert.
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'devices.lightingPage.use' }));
    });
    expect(screen.getByRole('switch', { name: 'devices.lightingPage.use' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('alert')).toHaveTextContent('devices.msiMysticLight.applyFailed');

    // Effect PUT failure renders inline alert at the effect control.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'devices.msiMysticLight.effect.wave' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('devices.msiMysticLight.applyFailed');
  });
});
