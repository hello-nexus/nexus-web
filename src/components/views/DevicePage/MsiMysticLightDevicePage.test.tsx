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
    expect(screen.queryByRole('slider', { name: 'devices.msiMysticLight.brightness' })).not.toBeInTheDocument();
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
    expect(screen.getByRole('slider', { name: 'devices.msiMysticLight.brightness' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.speed' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'devices.msiMysticLight.rainbow' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'devices.msiMysticLight.reverseDirection' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('common.hexColor')).not.toBeInTheDocument();
    unmount();

    // Off: no brightness, no speed, no color.
    mockGet.mockResolvedValue(makeLighting({ effect: 'off' }));
    const offRender = render(<MsiMysticLightDevicePage />);
    await act(async () => {});
    expect(screen.queryByRole('slider', { name: 'devices.msiMysticLight.brightness' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'devices.msiMysticLight.speed' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('common.hexColor')).not.toBeInTheDocument();
    offRender.unmount();

    // Flame: 2 colors, speed, brightness, no rainbow/direction.
    mockGet.mockResolvedValue(makeLighting({ effect: 'flame', colors: ['#ff0000', '#ff6400'] }));
    const flameRender = render(<MsiMysticLightDevicePage />);
    await act(async () => {});
    expect(screen.getAllByLabelText('common.hexColor')).toHaveLength(2);
    expect(screen.getByRole('slider', { name: 'devices.msiMysticLight.brightness' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.speed' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'devices.msiMysticLight.rainbow' })).not.toBeInTheDocument();
    flameRender.unmount();

    // Steady: 1 color, brightness, no speed.
    mockGet.mockResolvedValue(makeLighting({ effect: 'steady', colors: ['#00ff00'] }));
    const steadyRender = render(<MsiMysticLightDevicePage />);
    await act(async () => {});
    expect(screen.getAllByLabelText('common.hexColor')).toHaveLength(1);
    expect(screen.getByRole('slider', { name: 'devices.msiMysticLight.brightness' })).toBeInTheDocument();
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

    const slider = screen.getByRole('slider', { name: 'devices.msiMysticLight.brightness' });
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
    const input = screen.getByRole('spinbutton', { name: 'devices.msiMysticLight.brightness' });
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
    const hexInput = screen.getByLabelText('common.hexColor');
    expect(hexInput).toBeDisabled();
    fireEvent.change(hexInput, { target: { value: '#00ff00' } });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('shows Wave and its controls when turning Nexus Control off reports a fallback wave restore', async () => {
    const controlDevice = vi.fn().mockResolvedValue(true);
    mockGet
      .mockResolvedValueOnce(makeLighting({ nexusControl: true, effect: null }))
      .mockResolvedValueOnce(makeLighting({ nexusControl: false, effect: 'wave', speed: 1, brightness: 5 }));

    await act(async () => {
      render(<MsiMysticLightDevicePage controlDevice={controlDevice} />);
    });

    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' })).toHaveTextContent('devices.msiMysticLight.boardDefault');
    expect(screen.queryByRole('slider', { name: 'devices.msiMysticLight.brightness' })).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'devices.lightingPage.use' }));
    });

    expect(controlDevice).toHaveBeenCalledWith('msi-mystic-light', false);
    const effectSelect = screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' });
    expect(effectSelect).not.toBeDisabled();
    expect(effectSelect).toHaveTextContent('devices.msiMysticLight.effect.wave');
    expect(screen.getByRole('slider', { name: 'devices.msiMysticLight.brightness' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.speed' })).not.toBeDisabled();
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

    // Effect PUT failure rolls back to confirmed value and renders inline alert at the effect control.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'devices.msiMysticLight.effect.wave' }));
    });
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' })).toHaveTextContent('devices.msiMysticLight.effect.steady');
  });

  it('does not snap back when an older PUT response resolves after a newer value was sent', async () => {
    vi.useFakeTimers();
    currentState = makeLighting({ effect: 'steady', brightness: 5 });
    mockGet.mockResolvedValue(currentState);

    let resolveFirst!: (value: MsiMysticLightLighting | null) => void;
    let resolveSecond!: (value: MsiMysticLightLighting | null) => void;
    mockSet
      .mockImplementationOnce(() => new Promise<MsiMysticLightLighting | null>(r => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise<MsiMysticLightLighting | null>(r => { resolveSecond = r; }));

    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    const slider = screen.getByRole('slider', { name: 'devices.msiMysticLight.brightness' });

    // Send first debounced drag (80% -> level 4).
    fireEvent.change(slider, { target: { value: '80' } });
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(mockSet).toHaveBeenNthCalledWith(1, { brightness: 4 });

    // Continue dragging to 40% -> level 2 and send second PUT before first resolves.
    fireEvent.change(slider, { target: { value: '40' } });
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(mockSet).toHaveBeenNthCalledWith(2, { brightness: 2 });

    // Older PUT response resolves first: slider must stay at 40%, never snap back to 80%.
    await act(async () => {
      resolveFirst(makeLighting({ effect: 'steady', brightness: 4 }));
    });
    expect(slider).toHaveValue('40');

    // Newer PUT response resolves cleanly.
    await act(async () => {
      resolveSecond(makeLighting({ effect: 'steady', brightness: 2 }));
    });
    expect(slider).toHaveValue('40');
  });

  it('preserves the second color when editing a 1-color effect between 2-color effects', async () => {
    currentState = makeLighting({ effect: 'flame', colors: ['#ff0000', '#ff6400'] });
    mockGet.mockResolvedValue(currentState);

    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    // Switch Flame -> Steady.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'devices.msiMysticLight.effect.steady' }));
    });

    // Edit Steady's single color: must send the full 2-color list so Flame's color 2 is not wiped.
    const hexInput = screen.getByLabelText('common.hexColor');
    await act(async () => {
      fireEvent.change(hexInput, { target: { value: '#00ff00' } });
      fireEvent.blur(hexInput);
    });
    expect(mockSet).toHaveBeenLastCalledWith({ colors: ['#00ff00', '#ff6400'] });

    // Switch Steady -> Flame: color 2 is still intact.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'devices.msiMysticLight.effect.flame' }));
    });
    const flameHexInputs = screen.getAllByLabelText('common.hexColor');
    expect(flameHexInputs).toHaveLength(2);
    expect(flameHexInputs[0]).toHaveValue('#00FF00');
    expect(flameHexInputs[1]).toHaveValue('#FF6400');
  });

  it('rolls back failed PUT and keeps inline error even if a focus refresh runs during the PUT', async () => {
    const confirmed = makeLighting({ effect: 'steady', brightness: 5 });
    mockGet.mockResolvedValue(confirmed);

    let resolvePut!: (value: MsiMysticLightLighting | null) => void;
    mockSet.mockImplementationOnce(() => new Promise<MsiMysticLightLighting | null>(r => { resolvePut = r; }));

    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'devices.msiMysticLight.effect.wave' }));
    });

    // Trigger a window focus refresh while the PUT is still in flight.
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    // Now fail the PUT: failure must not be swallowed, error shows, and effect rolls back to Steady.
    await act(async () => {
      resolvePut(null);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('devices.msiMysticLight.applyFailed');
    expect(screen.getByRole('button', { name: 'devices.msiMysticLight.effectLabel' })).toHaveTextContent('devices.msiMysticLight.effect.steady');
  });

  it('shows inline errors under every control in a failed merged PUT and rolls back all of them', async () => {
    vi.useFakeTimers();
    const confirmed = makeLighting({ effect: 'steady', brightness: 5, colors: ['#ff0000', '#ff6400'] });
    mockGet.mockResolvedValue(confirmed);
    mockSet.mockResolvedValueOnce(null);

    await act(async () => {
      render(<MsiMysticLightDevicePage />);
    });

    const slider = screen.getByRole('slider', { name: 'devices.msiMysticLight.brightness' });
    const hexInput = screen.getByLabelText('common.hexColor');

    // Queue brightness (debounced) then commit color (merges into one PUT and flushes immediately).
    fireEvent.change(slider, { target: { value: '40' } });
    await act(async () => {
      fireEvent.change(hexInput, { target: { value: '#00ff00' } });
      fireEvent.blur(hexInput);
    });

    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(mockSet).toHaveBeenCalledWith({ brightness: 2, colors: ['#00ff00', '#ff6400'] });
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    expect(slider).toHaveValue('100');
    expect(hexInput).toHaveValue('#FF0000');
  });

  it('flushes a pending debounced change before toggling Nexus Control and on unmount', async () => {
    vi.useFakeTimers();
    const order: string[] = [];
    currentState = makeLighting({ effect: 'steady', brightness: 5 });
    mockGet.mockResolvedValue(currentState);
    mockSet.mockImplementation(async (patch: Record<string, unknown>) => {
      order.push(`put:${JSON.stringify(patch)}`);
      currentState = { ...currentState, ...(patch as Partial<MsiMysticLightLighting>) };
      return currentState;
    });
    const controlDevice = vi.fn().mockImplementation(async () => {
      order.push('control');
      return true;
    });

    const { unmount } = render(<MsiMysticLightDevicePage controlDevice={controlDevice} />);
    await act(async () => {});

    const slider = screen.getByRole('slider', { name: 'devices.msiMysticLight.brightness' });

    // Queue debounced brightness change, then toggle Nexus Control before debounce timer fires.
    fireEvent.change(slider, { target: { value: '40' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'devices.lightingPage.use' }));
    });
    expect(order).toEqual(['put:{"brightness":2}', 'control']);

    // Queue another debounced change and unmount before timer fires: must flush instead of drop.
    fireEvent.change(slider, { target: { value: '60' } });
    unmount();
    expect(mockSet).toHaveBeenLastCalledWith({ brightness: 3 });
  });
});
