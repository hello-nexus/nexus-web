import { describe, expect, it } from 'vitest';
import { studioBlock } from './studioBlocks';

// Runs the wipe block's shipped edge statements (the lines after x is picked) as JS.
function wipeAt(softness: number, speed = 1) {
  const source = studioBlock('wipe')!.code.split('\n').slice(-2).join('\n');
  const code = source
    .replace(/\bfloat\s+/g, 'let ')
    .replace(/\$speed/g, `(${speed})`)
    .replace(/\$softness/g, String(softness));
  const glsl = {
    fract: (v: number) => v - Math.floor(v),
    mod: (a: number, b: number) => a - b * Math.floor(a / b),
    floor: Math.floor,
    mix: (a: number, b: number, k: number) => a + (b - a) * k,
    smoothstep: (e0: number, e1: number, v: number) => {
      const k = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
      return k * k * (3 - 2 * k);
    },
  };
  const run = new Function('t', 'x', ...Object.keys(glsl), `let f; ${code}; return f;`);
  const rate = Number(/float ph = t \* \$speed \* ([\d.]+);/.exec(source)![1]);
  const passLength = 1 / (rate * Math.abs(speed));
  return (passes: number, x: number) => run(passes * passLength, x, ...Object.values(glsl)) as number;
}

const positions = Array.from({ length: 101 }, (_, i) => i / 100);

describe('wipe', () => {
  const cases = [1, -1].flatMap(speed => [0.002, 0.25, 0.5].map(softness => [speed, softness]));
  it.each(cases)('fully covers the strip when the sides swap at speed %s, softness %s', (speed, softness) => {
    const f = wipeAt(softness, speed);
    const side = f(1, 0);
    expect([0, 1]).toContain(side);
    for (const x of positions) {
      expect(f(1, x)).toBeCloseTo(side, 3);
      expect(Math.abs(f(1 - 1e-5, x) - f(1 + 1e-5, x))).toBeLessThan(0.01);
    }
  });

  it('keeps a hard edge where it was', () => {
    const f = wipeAt(0.002);
    expect(f(0.5, 0.49)).toBe(1);
    expect(f(0.5, 0.51)).toBe(0);
  });
});

// Runs the wipefill block's shipped timing statements (the lines after x is picked) as JS.
function fillAt(params: { speed?: number; softness?: number; hold?: number; drain?: number; drainDir?: number }) {
  const p = { speed: 1, softness: 0.002, hold: 1, drain: 3, drainDir: 0, ...params };
  const lines = studioBlock('wipefill')!.code.split('\n');
  const source = lines.slice(lines.findIndex(l => l.startsWith('float rate'))).join('\n');
  const code = source
    .replace(/\bfloat\s+/g, 'let ')
    .replace(/\$(speed|softness|hold|drainDir|drain)/g, (_m, k: keyof typeof p) => `(${p[k]})`);
  const glsl = {
    abs: Math.abs,
    mod: (a: number, b: number) => a - b * Math.floor(a / b),
    clamp: (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v)),
    smoothstep: (e0: number, e1: number, v: number) => {
      const k = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
      return k * k * (3 - 2 * k);
    },
  };
  const run = new Function('t', 'x', ...Object.keys(glsl), `let f = 0; ${code}; return f;`);
  // The shader starts half a fill in; undo that so t = 0 is the empty start, except at speed 0 where the offset is the point.
  const start = p.speed === 0 ? 0 : 0.5 / (Math.abs(p.speed) * 0.25);
  return (t: number, x: number) => run(t - start, x, ...Object.values(glsl)) as number;
}

describe('wipefill', () => {
  // The default speed, hold and drain, in seconds: fill, end of hold, and end of drain.
  const FILL = 4;
  const HOLD_END = 5;
  const CYCLE = HOLD_END + FILL / 3;
  const softnesses = [0.002, 0.25, 0.5];

  it('starts empty and fills in the pass direction', () => {
    const f = fillAt({});
    for (const x of positions) expect(f(0, x)).toBe(0);
    expect(f(FILL / 2, 0.4)).toBe(1);
    expect(f(FILL / 2, 0.6)).toBe(0);
  });

  it.each(softnesses)('is fully lit when the fill ends and holds, softness %s', softness => {
    const f = fillAt({ softness });
    for (const x of positions) {
      expect(f(FILL - 1e-6, x)).toBeCloseTo(1, 3);
      expect(f(FILL + 0.5, x)).toBe(1);
      expect(f(HOLD_END - 1e-6, x)).toBe(1);
    }
  });

  it.each(softnesses)('drains back toward the start and ends fully clear, softness %s', softness => {
    const f = fillAt({ softness });
    const mid = (HOLD_END + CYCLE) / 2;
    if (softness < 0.01) {
      expect(f(mid, 0.1)).toBe(1);
      expect(f(mid, 0.9)).toBe(0);
    }
    for (const x of positions) {
      expect(f(HOLD_END + 1e-6, x)).toBeCloseTo(1, 3);
      expect(f(CYCLE - 1e-6, x)).toBeCloseTo(0, 3);
      expect(f(CYCLE + 1e-6, x)).toBeCloseTo(0, 3);
    }
  });

  it.each(softnesses)('drains in the fill direction when asked, softness %s', softness => {
    const f = fillAt({ softness, drainDir: 1 });
    const mid = (HOLD_END + CYCLE) / 2;
    if (softness < 0.01) {
      expect(f(mid, 0.1)).toBe(0);
      expect(f(mid, 0.9)).toBe(1);
    }
    for (const x of positions) {
      expect(f(HOLD_END + 1e-6, x)).toBeCloseTo(1, 3);
      expect(f(CYCLE - 1e-6, x)).toBeCloseTo(0, 3);
    }
  });

  it('drains faster as drain speed rises', () => {
    const slow = fillAt({ drain: 1 });
    const fast = fillAt({ drain: 6 });
    expect(slow(HOLD_END + 1, 0.5)).toBe(1);
    expect(fast(HOLD_END + 1, 0.5)).toBe(0);
  });

  it('drains straight after the fill with no hold', () => {
    const f = fillAt({ hold: 0 });
    expect(f(FILL - 1e-6, 0.9)).toBeCloseTo(1, 3);
    expect(f(FILL + 0.5, 0.9)).toBe(0);
  });

  it('repeats every cycle and scales with speed', () => {
    const f = fillAt({});
    for (const x of positions) expect(f(1 + CYCLE, x)).toBeCloseTo(f(1, x), 6);
    const twice = fillAt({ speed: 2 });
    for (const x of positions) expect(twice(1, x)).toBeCloseTo(f(2, x), 6);
  });

  it('freezes mid-fill at speed 0 with both colors showing', () => {
    const f = fillAt({ speed: 0 });
    expect(f(0, 0.1)).toBe(1);
    expect(f(0, 0.9)).toBe(0);
    expect(f(123, 0.1)).toBe(1);
  });

  it('leaves the wipe block as it shipped', () => {
    expect(studioBlock('wipe')!.params.map(p => p.key)).toEqual(['shape', 'angle', 'speed', 'softness']);
  });
});
