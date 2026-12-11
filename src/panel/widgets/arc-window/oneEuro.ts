import type { Vec3 } from './curvedWindow';

// The One Euro filter (Casiez, Roussel and Vogel, 2012) on the eye's position: heavy smoothing while the phone is
// nearly still, which removes hand tremor and sensor noise, and a cutoff that rises with speed, so a real movement
// passes with little lag. Speed is measured in degrees of the eye's travel about the display, so one setting
// serves whatever the viewing distance.

export interface OneEuroOptions {
  /** Cutoff at rest, Hz. */
  minCutoff: number;
  /** How fast the cutoff rises with speed, Hz per (degree per second). */
  beta: number;
  /** Cutoff of the speed estimate itself, Hz. */
  dCutoff: number;
}

export const EYE_FILTER: OneEuroOptions = { minCutoff: 0.5, beta: 0.05, dCutoff: 1 };

/** The smoothing factor of a first-order low-pass with this cutoff over a step of dtSec. */
const alpha = (cutoffHz: number, dtSec: number) => {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSec);
};

export class EyeFilter {
  private readonly options: OneEuroOptions;
  private last: Vec3 | null = null;
  private lastRaw: Vec3 | null = null;
  private lastT = 0;
  private speed = { x: 0, y: 0, z: 0 };

  constructor(options: OneEuroOptions = EYE_FILTER) {
    this.options = options;
  }

  reset(): void {
    this.last = null;
    this.lastRaw = null;
  }

  /** The filtered eye for a raw one observed at `tMs`. */
  filter(raw: Vec3, tMs: number): Vec3 {
    if (!this.last || !this.lastRaw) {
      this.last = raw;
      this.lastRaw = raw;
      this.lastT = tMs;
      return raw;
    }
    const dt = Math.max(1e-3, (tMs - this.lastT) / 1000);
    this.lastT = tMs;
    const { minCutoff, beta, dCutoff } = this.options;
    // The speed of the raw eye, smoothed, in degrees of travel per second.
    const ad = alpha(dCutoff, dt);
    const raw3 = [raw.x - this.lastRaw.x, raw.y - this.lastRaw.y, raw.z - this.lastRaw.z];
    this.speed = {
      x: this.speed.x + ad * (raw3[0] / dt - this.speed.x),
      y: this.speed.y + ad * (raw3[1] / dt - this.speed.y),
      z: this.speed.z + ad * (raw3[2] / dt - this.speed.z),
    };
    this.lastRaw = raw;
    const dist = Math.max(1, Math.hypot(raw.x, raw.y, raw.z));
    const degPerSec = (Math.hypot(this.speed.x, this.speed.y, this.speed.z) / dist) * (180 / Math.PI);
    const a = alpha(minCutoff + beta * degPerSec, dt);
    this.last = {
      x: this.last.x + a * (raw.x - this.last.x),
      y: this.last.y + a * (raw.y - this.last.y),
      z: this.last.z + a * (raw.z - this.last.z),
    };
    return this.last;
  }
}
