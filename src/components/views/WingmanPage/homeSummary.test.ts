import { describe, expect, it } from 'vitest';
import type { FpsRangeSession } from '../../../api/fps';
import type { GuardResponse } from '../../../api/cooling';
import { gamingWeek, guardCatch, homeExamples, homeSuggestions, longestSession, shortenName, shortenNameParams } from './homeSummary';

const HOUR = 3_600_000;
const play = (gameKey: string, startedUtcMs: number, hours: number, avgFps = 100): FpsRangeSession => ({
  id: `${gameKey}-${startedUtcMs}`, gameKey, name: gameKey, store: 'steam', startedUtcMs, endedUtcMs: startedUtcMs + hours * HOUR, avgFps,
});

describe('guardCatch', () => {
  const now = 100 * 86_400_000;
  const guardWith = (lastTrip: GuardResponse['lastTrip']) => ({ lastTrip } as GuardResponse);
  it('reports a recent ended trip', () => {
    expect(guardCatch(guardWith({ atUtcMs: now - 1000, peakC: 94.6, reason: 'limit', escalated: false, endedAtUtcMs: now - 500 }), now)).toEqual({ peakC: 94.6, atUtcMs: now - 1000 });
  });
  it('ignores a trip still active, an old one, or none', () => {
    expect(guardCatch(guardWith({ atUtcMs: now - 1000, peakC: 94, reason: 'limit', escalated: false, endedAtUtcMs: null }), now)).toBeNull();
    expect(guardCatch(guardWith({ atUtcMs: now - 8 * 86_400_000, peakC: 94, reason: 'limit', escalated: false, endedAtUtcMs: now - 8 * 86_400_000 + 1000 }), now)).toBeNull();
    expect(guardCatch(guardWith({ atUtcMs: now - 1000, peakC: Number.NaN, reason: 'limit', escalated: false, endedAtUtcMs: now }), now)).toBeNull();
    expect(guardCatch(guardWith(null), now)).toBeNull();
    expect(guardCatch(null, now)).toBeNull();
  });
});

describe('gamingWeek', () => {
  const from = 10 * 24 * HOUR;
  const to = from + 7 * 24 * HOUR;
  it('sums the time in the window, names the most played game and weights its FPS by time', () => {
    const result = gamingWeek([play('A', from + HOUR, 1, 90), play('B', from + 5 * HOUR, 2, 140), play('B', from + 10 * HOUR, 1, 80)], from, to);
    expect(result?.ms).toBe(4 * HOUR);
    expect(result?.topGame).toBe('B');
    expect(result?.topAvgFps).toBeCloseTo(120);
  });
  it('keeps the time of a session with no FPS but leaves it out of the average', () => {
    const result = gamingWeek([play('B', from + HOUR, 2, 100), play('B', from + 5 * HOUR, 2, 0)], from, to);
    expect(result?.ms).toBe(4 * HOUR);
    expect(result?.topAvgFps).toBe(100);
  });
  it('has no average when no session of the top game reports FPS', () => {
    expect(gamingWeek([play('B', from + HOUR, 2, 0)], from, to)).toMatchObject({ ms: 2 * HOUR, topGame: 'B', topAvgFps: null });
  });
  it('counts only the part of a session inside the window and ignores one outside it', () => {
    const result = gamingWeek([play('A', from - 2 * HOUR, 3, 100), play('Old', from - 30 * HOUR, 2, 100)], from, to);
    expect(result?.ms).toBe(HOUR);
    expect(result?.topGame).toBe('A');
  });
  it('is null with no play in the window', () => {
    expect(gamingWeek([], from, to)).toBeNull();
    expect(gamingWeek([play('Old', from - 30 * HOUR, 2)], from, to)).toBeNull();
  });
});

describe('longestSession', () => {
  const from = 10 * 24 * HOUR;
  const to = from + 7 * 24 * HOUR;
  it('names the longest single session, clipped to the window', () => {
    expect(longestSession([play('A', from + HOUR, 1), play('B', from + 5 * HOUR, 3), play('A', from - 2 * HOUR, 10)], from, to)).toEqual({ ms: 8 * HOUR, game: 'A', gameKey: 'A' });
  });
  it('is null with no play in the window', () => {
    expect(longestSession([], from, to)).toBeNull();
    expect(longestSession([play('Old', from - 30 * HOUR, 2)], from, to)).toBeNull();
  });
});

describe('homeExamples', () => {
  const none = { topApp: null, hottestPart: null, topGame: null };
  const all = { topApp: 'Chrome', hottestPart: 'GPU', topGame: 'Doom' };
  it('grounds the prompts in this PC when its data is known', () => {
    const keys = homeExamples(all);
    expect(keys.find(e => e.id === 'appCpu')).toMatchObject({ key: 'wingman.home.example.appCpu', params: { app: 'Chrome' } });
    expect(keys.find(e => e.id === 'hot')).toMatchObject({ params: { part: 'GPU' } });
    expect(keys.find(e => e.id === 'gamePerf')).toMatchObject({ params: { game: 'Doom' } });
    expect(keys.find(e => e.id === 'lightingGame')).toMatchObject({ params: { game: 'Doom' } });
  });
  it('falls back to a general prompt, with no params, when it knows nothing', () => {
    const examples = homeExamples(none);
    expect(examples.map(e => e.key)).toContain('wingman.home.example.appCpuGeneral');
    expect(examples.map(e => e.key)).toContain('wingman.home.example.hotGeneral');
    expect(examples.every(e => e.params === undefined)).toBe(true);
  });
  it('offers 12 to 18 examples across analyze, report, build and tune, each id once', () => {
    for (const ctx of [none, all]) {
      const examples = homeExamples(ctx);
      expect(examples.length).toBeGreaterThanOrEqual(12);
      expect(examples.length).toBeLessThanOrEqual(18);
      expect(new Set(examples.map(e => e.id)).size).toBe(examples.length);
      expect([...new Set(examples.map(e => e.group))].sort()).toEqual(['analyze', 'build', 'report', 'tune']);
    }
  });
  it('adds three scan examples that need no context', () => {
    expect(homeExamples(none).filter(e => e.id.startsWith('scan')).map(e => [e.id, e.group])).toEqual([['scanSlowing', 'analyze'], ['scanFlagged', 'analyze'], ['scanStartup', 'tune']]);
  });
});

describe('homeSuggestions', () => {
  const none = { topApp: null, hottestPart: null, topGame: null };
  const all = { topApp: 'Chrome', hottestPart: 'GPU', topGame: 'Doom' };
  it('picks four, naming this PC first and always keeping the lighting game example', () => {
    const picks = homeSuggestions(homeExamples(all));
    expect(picks).toHaveLength(4);
    expect(picks.map(e => e.id)).toEqual(['appCpu', 'hot', 'gamePerf', 'lightingGame']);
  });
  it('falls back to general prompts with nothing personal to name', () => {
    const picks = homeSuggestions(homeExamples(none));
    expect(picks).toHaveLength(4);
    expect(picks.every(e => e.params === undefined)).toBe(true);
  });
  it('puts grounded prompts ahead of general ones', () => {
    const picks = homeSuggestions(homeExamples({ topApp: 'Chrome', hottestPart: null, topGame: null }));
    expect(picks[0].id).toBe('appCpu');
  });
});

describe('shortenName', () => {
  it('keeps a short name and drops a trailing bracketed suffix', () => {
    expect(shortenName('Chrome')).toBe('Chrome');
    expect(shortenName('Unity Hub Editor (Very Long Project Name Build Pipeline)')).toBe('Unity Hub Editor');
    expect(shortenName('Tool [x64]')).toBe('Tool');
  });
  it('cuts a long name with an ellipsis, and never returns an empty one', () => {
    const out = shortenName('A'.repeat(60));
    expect(out).toHaveLength(24);
    expect(out.endsWith('\u2026')).toBe(true);
    expect(shortenName('(only brackets)')).toBe('(only brackets)');
  });
  it('strips full-width brackets and cuts by user-perceived character, never inside an emoji', () => {
    expect(shortenName('\u30c4\u30fc\u30eb\uff08\u30d9\u30fc\u30bf\u7248\uff09')).toBe('\u30c4\u30fc\u30eb');
    expect(shortenName('\u30b2\u30fc\u30e0\u3010\u4f53\u9a13\u7248\u3011')).toBe('\u30b2\u30fc\u30e0');
    const emoji = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'.repeat(30);
    const out = shortenName(emoji);
    expect(Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(out)).length).toBe(24);
    expect(out.endsWith('\u2026')).toBe(true);
  });
  it('shortens only the name params', () => {
    expect(shortenNameParams({ app: 'B'.repeat(40), part: 'CPU' })).toEqual({ app: `${'B'.repeat(23)}\u2026`, part: 'CPU' });
    expect(shortenNameParams(undefined)).toBeUndefined();
  });
});
