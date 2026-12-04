import { deviceLedBytes } from '../../../../lib/deviceLedBytes';
import type { LedFrame } from '../../../../lib/ledFrameStore';

const SAMPLES = 4;

/** CSS background for a device's current output: solid for one colour, a gradient for several, null when off or undriven. */
export function deviceStripBackground(frame: LedFrame, frameIndex: number | undefined): string | null {
  const bytes = deviceLedBytes(frame.plain, frameIndex) ?? deviceLedBytes(frame.devices, frameIndex);
  if (!bytes) return null;
  const leds = Math.floor(bytes.length / 3);
  const colors: string[] = [];
  let lit = false;
  for (let i = 0; i < SAMPLES; i++) {
    const led = Math.round((i * (leds - 1)) / (SAMPLES - 1));
    const r = bytes[led * 3];
    const g = bytes[led * 3 + 1];
    const b = bytes[led * 3 + 2];
    if (r + g + b > 0) lit = true;
    colors.push(`rgb(${r}, ${g}, ${b})`);
  }
  if (!lit) return null;
  return colors.every(c => c === colors[0]) ? colors[0] : `linear-gradient(135deg, ${colors.join(', ')})`;
}
