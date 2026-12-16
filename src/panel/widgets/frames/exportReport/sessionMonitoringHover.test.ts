import { describe, expect, it, vi } from 'vitest';
import type { AppWindowSeries } from '../../../../api/monitoringHistoryApps';
import { unpackMonitoring } from '../../../../reportViewer/historyPack';
import { HOVER_TOP_APPS, fillAppGaps, topAppsAtHover } from '../../monitoring/page/appWindowHelpers';
import { fillReportAppGaps } from '../../../../reportViewer/reportApps';
import { fetchSessionMonitoring, type SessionMonitoringDeps } from './sessionMonitoring';

const FROM = 1_000_000;
const STEP = 5_000;
const POINTS = 160;
const TO = FROM + (POINTS - 1) * STEP;

// Deterministic pseudo-random, so a failure reproduces.
function rng(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}

/** A busy desktop: apps that lead only for a stretch, idle ones tied at zero, apps absent for many samples, and exact ties. */
function fullResponse(appCount: number): AppWindowSeries[] {
  const rand = rng(7);
  const apps: AppWindowSeries[] = [];
  for (let a = 0; a < appCount; a++) {
    const start = Math.floor(rand() * POINTS * 0.8);
    const len = 5 + Math.floor(rand() * 60);
    const burst = a % 7 === 0;
    const points: AppWindowSeries['points'] = [];
    for (let i = start; i < Math.min(POINTS, start + len); i++) {
      if (rand() < 0.15) continue;
      // Integers and tenths survive the report's 4-digit quantization exactly.
      const value = a % 5 === 0 ? 0 : burst ? 40 + Math.floor(rand() * 40) : Math.round(rand() * 100) / 10;
      points.push({ t: FROM + i * STEP, avg: value });
    }
    if (points.length > 0) apps.push({ name: `app${a}`, avg: 1, max: 2, points });
  }
  return apps;
}

function depsFor(full: AppWindowSeries[]): SessionMonitoringDeps {
  const series = [{ id: 'cpu', kind: 'cpu' as const, name: 'CPU', points: [{ t: FROM, avg: 1, max: 1 }] }];
  const history = vi.fn(async () => ({ data: { supported: true, retentionDays: 7, stepSeconds: 5, series }, mocked: false, unsupported: false }));
  return {
    history: history as never,
    apps: vi.fn(async () => ({ data: { supported: true, apps: full }, mocked: false, unsupported: false })),
    sessions: vi.fn(async () => ({ sessions: [] })) as never,
    fans: vi.fn(async () => null) as never,
    processInfo: vi.fn(async () => ({ data: null, mocked: false, unsupported: true })),
  };
}

describe('the report keeps every bucket of the hover top list exact', () => {
  it('lists the same apps with the same values at every instant as the full untrimmed response', async () => {
    const full = fullResponse(120);
    const packed = await fetchSessionMonitoring(FROM, TO, '', '', depsFor(full));
    const kept = unpackMonitoring(packed!).apps.cpu!;
    expect(kept.length).toBeLessThan(full.length);

    const filledFull = full.map(a => ({ ...a, points: fillAppGaps(a.points) }));
    const filledKept = kept.map(a => ({ ...a, points: fillAppGaps(a.points) }));
    let checked = 0;
    // Every 0.5 s across the session plus the ends, which covers every midpoint between 5 s samples.
    for (let t = FROM - 2_000; t <= TO + 2_000; t += 500) {
      expect(topAppsAtHover(filledKept, t, HOVER_TOP_APPS)).toEqual(topAppsAtHover(filledFull, t, HOVER_TOP_APPS));
      checked++;
    }
    expect(checked).toBeGreaterThan(1500);
  });

  it('keeps every bucket exact when apps sit on different, uneven time grids', async () => {
    const rand = rng(11);
    const full: AppWindowSeries[] = Array.from({ length: 40 }, (_, a) => {
      const points: AppWindowSeries['points'] = [];
      let t = FROM + Math.floor(rand() * 4_000);
      while (t < TO) {
        points.push({ t, avg: Math.round(rand() * 200) / 10 });
        t += 1_000 + Math.floor(rand() * 9_000);
      }
      return { name: `u${a}`, avg: 1, max: 2, points };
    });
    const kept = unpackMonitoring((await fetchSessionMonitoring(FROM, TO, '', '', depsFor(full)))!).apps.cpu!;
    const filledFull = full.map(a => ({ ...a, points: fillAppGaps(a.points) }));
    const filledKept = kept.map(a => ({ ...a, points: fillAppGaps(a.points) }));
    for (let t = FROM - 1_000; t <= TO + 1_000; t += 250) {
      expect(topAppsAtHover(filledKept, t, HOVER_TOP_APPS)).toEqual(topAppsAtHover(filledFull, t, HOVER_TOP_APPS));
    }
  });

  it('keeps the late-session top list exact on a series past the page\'s own fill cap', async () => {
    const samples = 1_200;
    const end = FROM + (samples - 1) * STEP;
    // The first app leads the early session, the second takes over after the page's own cap would have cut the series.
    const early: AppWindowSeries = { name: 'early', avg: 1, max: 2, points: Array.from({ length: samples }, (_, i) => ({ t: FROM + i * STEP, avg: i < 700 ? 50 : 1 })) };
    const late: AppWindowSeries = { name: 'late', avg: 1, max: 2, points: Array.from({ length: samples }, (_, i) => ({ t: FROM + i * STEP, avg: i < 700 ? 1 : 80 })) };
    const fillers = Array.from({ length: 12 }, (_, a) => ({ name: `f${a}`, avg: 1, max: 2, points: Array.from({ length: samples }, (_, i) => ({ t: FROM + i * STEP, avg: 10 + a })) }));
    const full = [early, late, ...fillers];
    const kept = unpackMonitoring((await fetchSessionMonitoring(FROM, end, '', '', depsFor(full)))!).apps.cpu!;
    const fill = (list: AppWindowSeries[]) => list.map(a => ({ ...a, points: fillReportAppGaps(a.points) }));
    const t = FROM + 1_100 * STEP;
    const fromReport = topAppsAtHover(fill(kept), t, HOVER_TOP_APPS);
    expect(fromReport).toEqual(topAppsAtHover(fill(full), t, HOVER_TOP_APPS));
    expect(fromReport[0]).toMatchObject({ name: 'late', value: 80 });
    expect(kept.find(a => a.name === 'late')!.points).toHaveLength(samples);
  });
});
