import { describe, expect, it } from 'vitest';
import { EyeFilter } from './oneEuro';

const noise = (i: number) => Math.sin(i * 12.9898) * 0.5; // a repeatable jitter in [-0.5, 0.5]

function run(filter: EyeFilter, frames: number, at: (i: number) => { x: number; y: number; z: number }, stepMs = 16.7) {
  const out = [];
  for (let i = 0; i < frames; i++) out.push(filter.filter(at(i), i * stepMs));
  return out;
}

describe('EyeFilter', () => {
  it('passes the first value through unchanged', () => {
    expect(new EyeFilter().filter({ x: 1, y: 2, z: 12 }, 0)).toEqual({ x: 1, y: 2, z: 12 });
  });

  it('suppresses jitter on a still eye', () => {
    const raw = (i: number) => ({ x: noise(i) * 0.1, y: noise(i + 7) * 0.1, z: 12 });
    const out = run(new EyeFilter(), 300, raw);
    const sd = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
    expect(sd(out.slice(60).map(p => p.x))).toBeLessThan(sd(Array.from({ length: 240 }, (_, i) => raw(i + 60).x)) * 0.35);
  });

  it('follows a fast sweep closely: the lag shrinks as the speed rises', () => {
    // 120 degrees a second at 12 inches: about 25 inches a second along x.
    const sweep = (speed: number) => (i: number) => ({ x: ((speed * Math.PI) / 180) * 12 * ((i * 16.7) / 1000), y: 0, z: 12 });
    const lagMs = (speed: number) => {
      const f = new EyeFilter();
      const out = run(f, 120, sweep(speed));
      const at = sweep(speed);
      const last = out[out.length - 1];
      const perMs = (((speed * Math.PI) / 180) * 12) / 1000;
      return (at(119).x - last.x) / perMs;
    };
    expect(lagMs(120)).toBeLessThan(lagMs(15));
    expect(lagMs(120)).toBeLessThan(120);
  });

  it('settles on a held value', () => {
    const out = run(new EyeFilter(), 400, i => ({ x: i < 100 ? 0 : 3, y: 0, z: 12 }));
    expect(out[out.length - 1].x).toBeCloseTo(3, 1);
  });
});
