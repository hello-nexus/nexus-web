import { describe, expect, it } from 'vitest';
import { packMonitoring, packPoints, quantize, unpackMonitoring, unpackPoints } from './historyPack';
import { sampleMonitoring } from './sampleReport';

describe('packPoints', () => {
  const pts = [
    { t: 1_000_000, avg: 12.6, max: 12.8 },
    { t: 1_002_000, avg: 8.84, max: 12.43 },
    { t: 1_004_000, avg: 5.5, max: 5.6 },
    { t: 1_010_000, avg: 7, max: 9 },
  ];

  it('round-trips times exactly, gaps included, and values at the quantized precision', () => {
    const back = unpackPoints(packPoints(pts));
    expect(back.map(p => p.t)).toEqual(pts.map(p => p.t));
    expect(back.map(p => p.avg)).toEqual(pts.map(p => quantize(p.avg)));
    expect(back.map(p => p.max)).toEqual(pts.map(p => quantize(p.max)));
  });

  it('stores times as steps on the series own grid', () => {
    const packed = packPoints(pts);
    expect(packed.step).toBe(2000);
    expect(packed.dt).toEqual([0, 1, 1, 3]);
    expect(packed.t0).toBe(1_000_000);
  });

  it('holds every column as plain numbers, and omits max for series without one', () => {
    const packed = packPoints([{ t: 5, avg: 1 }, { t: 9, avg: 2 }]);
    expect(packed.max).toBeUndefined();
    expect(unpackPoints(packed)).toEqual([{ t: 5, avg: 1, max: 1 }, { t: 9, avg: 2, max: 2 }]);
  });

  it('copes with empty and single-point series', () => {
    expect(unpackPoints(packPoints([]))).toEqual([]);
    expect(unpackPoints(packPoints([{ t: 7, avg: 3, max: 4 }]))).toEqual([{ t: 7, avg: 3, max: 4 }]);
  });

  it('quantizes to four significant digits, never below what the UI shows', () => {
    expect(quantize(12.6789)).toBe(12.68);
    expect(quantize(7312345)).toBe(7312000);
    expect(quantize(1515)).toBe(1515);
    expect(quantize(Number.NaN)).toBe(0);
  });
});

describe('packMonitoring', () => {
  it('round-trips a whole monitoring block', () => {
    const m = sampleMonitoring();
    const back = unpackMonitoring(packMonitoring(m));
    expect(Object.keys(back.tabs)).toEqual(Object.keys(m.tabs));
    expect(back.tabs.cpu!.map(s => s.id)).toEqual(m.tabs.cpu!.map(s => s.id));
    expect(back.tabs.cpu![0].points.map(p => p.t)).toEqual(m.tabs.cpu![0].points.map(p => p.t));
    expect(back.fps.map(p => p.t)).toEqual(m.fps.map(p => p.t));
    expect(back.fans.map(s => s.name)).toEqual(m.fans.map(s => s.name));
    expect(back.apps.cpu![0].points.map(p => p.t)).toEqual(m.apps.cpu![0].points.map(p => p.t));
    expect(back.fpsSessions).toEqual(m.fpsSessions);
  });

  it('is smaller than the expanded form', () => {
    const m = sampleMonitoring();
    expect(JSON.stringify(packMonitoring(m)).length).toBeLessThan(JSON.stringify(m).length * 0.6);
  });
});

describe('app runs', () => {
  it('round-trips and packs an idle app small', async () => {
    const { packRuns, unpackRuns } = await import('./historyPack');
    const values = [0, 0, 0, 0, 0, 0, 5, 5, 7, 0, 0, 0, 0];
    expect(unpackRuns(packRuns(values))).toEqual(values);
    expect(packRuns(new Array(720).fill(0))).toEqual([-720, 0]);
  });
});

describe('older reports', () => {
  it('unpacks an app pack with no runs, flags or info', async () => {
    const { unpackMonitoring } = await import('./historyPack');
    const packed = {
      stepSeconds: 5, tabs: {}, fans: [], fps: { t0: 0, step: 1, dt: [], avg: [] }, fpsSessions: [], fanRoles: [], primaryGpu: '',
      apps: { cpu: [{ name: 'game.exe', avg: 4, max: 9, p: { t0: 1000, step: 5000, dt: [0, 1, 1], avg: [0, 0, 3] } }] },
    };
    const m = unpackMonitoring(packed as never);
    expect(m.apps.cpu![0].points).toEqual([{ t: 1000, avg: 0 }, { t: 6000, avg: 0 }, { t: 11000, avg: 3 }]);
    expect(m.apps.cpu![0].isApp).toBeUndefined();
    expect(m.appInfo).toBeUndefined();
  });

  it('never writes a negative value that could read as a run header', async () => {
    const { packRuns, unpackRuns } = await import('./historyPack');
    expect(unpackRuns(packRuns([-3, 2, -1]))).toEqual([0, 2, 0]);
  });
});
