import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceStripIndicators } from './DeviceStripIndicators';
import { clearLedFrame, publishLedFrame } from '../../../../lib/ledFrameStore';
import type { LightingDevice } from '../../../../api/lighting';

const dev = (id: string, frameIndex: number): LightingDevice => ({
  id, name: id, ledsOn: true, ledCount: 4, frameIndex,
  canvasX: 0, canvasY: 0, canvasW: 1000, canvasH: 600, canvasRotation: 0,
});
const leds = (...rgb: number[][]) => new Uint8Array(rgb.flat());

afterEach(() => clearLedFrame());

describe('DeviceStripIndicators', () => {
  it('paints a static colour solid, a multi-colour effect as a gradient, and an off device dim', () => {
    publishLedFrame(null, 0, 0, new Map([
      [0, leds([255, 0, 0], [255, 0, 0], [255, 0, 0], [255, 0, 0])],
      [1, leds([255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0])],
      [2, leds([0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0])],
    ]));
    render(<DeviceStripIndicators label="Devices" selectedIds={new Set()} onSelect={() => {}} devices={[dev('solid', 0), dev('fx', 1), dev('off', 2)]} />);
    const bg = (name: string) => (screen.getByLabelText(name).querySelector('[data-lit]') as HTMLElement);
    expect(bg('solid').style.background).toBe('rgb(255, 0, 0)');
    expect(bg('solid').dataset.lit).toBe('true');
    expect(bg('fx').style.background).toContain('linear-gradient');
    expect(bg('off').style.background).toBe('');
    expect(bg('off').dataset.lit).toBe('false');
  });

  it('rings selected devices only', () => {
    render(<DeviceStripIndicators label="Devices" selectedIds={new Set(['b'])} onSelect={() => {}} devices={[dev('a', 0), dev('b', 1)]} />);
    expect(screen.getByLabelText('a').className).not.toBe(screen.getByLabelText('b').className);
  });

  it('reports the pressed device', () => {
    const onSelect = vi.fn();
    render(<DeviceStripIndicators label="Devices" selectedIds={new Set()} onSelect={onSelect} devices={[dev('a', 0), dev('b', 1)]} />);
    fireEvent.click(screen.getByRole('button', { name: 'b' }));
    expect(onSelect).toHaveBeenCalledWith('b');
  });
});
