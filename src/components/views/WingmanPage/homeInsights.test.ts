import { describe, expect, it } from 'vitest';
import type { DiagnosticsTemperaturesResponse, DiagnosticsSystemResponse, DiagnosticsSmartResponse } from '../../../api/diagnostics';
import type { GuardResponse } from '../../../api/cooling';
import type { TemperatureAppUsage } from '../../../api/homeInsights';
import {
  EMPTY_HOME_INPUTS, activeDayCard, appPeakCard, buildHomeCards, busiestHourCard, guardCard, hotAppCard, localDateKey, longestSessionCard,
  makeHomeFormat, mostPlayedCard, peakTempCard, powerOnCard, stabilityCard, HOME_CARD_COUNT, exampleContext, weekDayKeys, type HomeInputs,
} from './homeInsights';

const fmt = makeHomeFormat('en-US', 'c', 'system');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date(2026, 11, 11, 12).getTime();
const temps = (over: Partial<DiagnosticsTemperaturesResponse> = {}): DiagnosticsTemperaturesResponse => ({
  supported: true, bucketMinutes: 5, retentionDays: 30, series: [], episodes: [], ...over,
});
const episode = (startMs: number, endMs: number) => ({ componentId: 'cpu', kind: 'cpu' as const, name: 'CPU', startUtc: new Date(startMs).toISOString(), endUtc: new Date(endMs).toISOString(), peakC: 95, thresholdC: 90 });
const tempApps = (buckets: TemperatureAppUsage['buckets']): TemperatureAppUsage => ({ supported: true, bucketMinutes: 5, buckets });
const slice = (appName: string, ms: number, appId = appName) => ({ appName, appId, ms });
const play = (name: string, startedUtcMs: number, hours: number, avgFps = 100) => ({ id: `${name}${startedUtcMs}`, gameKey: name, name, store: 'steam', startedUtcMs, endedUtcMs: startedUtcMs + hours * HOUR, avgFps });

describe('hotAppCard', () => {
  const t0 = NOW - 2 * DAY;
  const MIN = 60_000;
  it('counts the episodes and names the app in the foreground for most of them', () => {
    const card = hotAppCard(
      temps({ episodes: [episode(t0, t0 + 10 * MIN), episode(t0 + 3 * HOUR, t0 + 3 * HOUR + 5 * MIN)] }),
      tempApps([
        { startUtcMs: t0, apps: [slice('Unity', 200_000), slice('Chrome', 50_000)] },
        { startUtcMs: t0 + 5 * MIN, apps: [slice('Unity', 100_000)] },
        { startUtcMs: t0 + 3 * HOUR, apps: [slice('Chrome', 60_000)] },
        { startUtcMs: t0 + 9 * HOUR, apps: [slice('Excel', 999_999)] },
      ]),
      fmt,
    );
    expect(card).toMatchObject({ id: 'hotApp', value: '2', detailKey: 'wingman.home.card.hotApp.detail', detailParams: { app: 'Unity' } });
    expect(card?.target).toEqual({ place: 'diagnostics', with: { sub: 'cooling', range: '7d', app: 'Unity' } });
  });
  it('formats the count for the locale', () => {
    const de = makeHomeFormat('de-DE', 'c', 'system');
    expect(hotAppCard(temps({ episodes: [episode(t0, t0 + 1000)], episodeTotal: 1234 }), null, de)?.value).toBe('1.234');
  });
  it('treats the end of an episode as exclusive: a bucket that starts at the end is not counted', () => {
    const card = hotAppCard(
      temps({ episodes: [episode(t0, t0 + 5 * MIN)] }),
      tempApps([{ startUtcMs: t0, apps: [slice('Unity', 100_000)] }, { startUtcMs: t0 + 5 * MIN, apps: [slice('Chrome', 300_000)] }]),
      fmt,
    );
    expect(card?.detailParams).toEqual({ app: 'Unity' });
  });
  it('weights a bucket by how much of it the episode covers', () => {
    const card = hotAppCard(
      temps({ episodes: [episode(t0 + 4 * MIN, t0 + 5 * MIN)] }),
      tempApps([{ startUtcMs: t0, apps: [slice('Long', 280_000)] }, { startUtcMs: t0 + 5 * MIN, apps: [slice('Short', 100_000)] }]),
      fmt,
    );
    // Long covers 1 of 5 minutes of its bucket (56 s of weight); the next bucket is outside the episode.
    expect(card?.detailParams).toEqual({ app: 'Long' });
  });
  it('does not count a bucket twice when two episodes share it', () => {
    const card = hotAppCard(
      temps({ episodes: [episode(t0, t0 + MIN), episode(t0 + 2 * MIN, t0 + 3 * MIN)] }),
      tempApps([
        { startUtcMs: t0, apps: [slice('Shared', 100_000)] },
        { startUtcMs: t0 + HOUR, apps: [slice('Other', 70_000)] },
      ]),
      fmt,
    );
    // Shared is covered 2 of 5 minutes once (40 s); counted per episode it would be 80 s and beat a full-bucket rival.
    expect(card?.detailParams).toEqual({ app: 'Shared' });
    const rival = hotAppCard(
      temps({ episodes: [episode(t0, t0 + MIN), episode(t0 + 2 * MIN, t0 + 3 * MIN), episode(t0 + HOUR, t0 + HOUR + 5 * MIN)] }),
      tempApps([
        { startUtcMs: t0, apps: [slice('Shared', 100_000)] },
        { startUtcMs: t0 + HOUR, apps: [slice('Rival', 60_000)] },
      ]),
      fmt,
    );
    expect(rival?.detailParams).toEqual({ app: 'Rival' });
  });
  it('uses the service total when the list was cut, and drops the app when none overlaps', () => {
    const card = hotAppCard(temps({ episodes: [episode(t0, t0 + 1000)], episodeTotal: 40 }), tempApps([]), fmt);
    expect(card).toMatchObject({ value: '40', detailKey: 'wingman.home.card.hotApp.detailNoApp', detailParams: {} });
  });
  it('is hidden with no episodes, unsupported or missing temperatures', () => {
    expect(hotAppCard(temps(), null, fmt)).toBeNull();
    expect(hotAppCard(temps({ supported: false, episodes: [episode(t0, t0 + 1)] }), null, fmt)).toBeNull();
    expect(hotAppCard(null, null, fmt)).toBeNull();
  });
});

describe('peakTempCard', () => {
  const point = (t: number, max: number) => ({ t, avg: max, max });
  it('shows the hottest CPU or GPU point with its weekday, ignoring other kinds', () => {
    const tue = new Date(2026, 11, 8, 15).getTime();
    const card = peakTempCard(temps({ series: [
      { id: 'cpu', kind: 'cpu', name: 'CPU', points: [point(NOW, 60), point(tue, 91.4)] },
      { id: 'gpu', kind: 'gpu', name: 'GPU', points: [point(NOW, 70)] },
      { id: 'ssd', kind: 'storage', name: 'SSD', points: [point(NOW, 99)] },
    ] }), fmt);
    expect(card).toMatchObject({ value: '91°C', detailParams: { part: 'CPU', day: 'Tuesday' } });
  });
  it('is hidden when empty, unsupported or missing', () => {
    expect(peakTempCard(temps({ series: [{ id: 'cpu', kind: 'cpu', name: 'CPU', points: [] }] }), fmt)).toBeNull();
    expect(peakTempCard(temps({ supported: false }), fmt)).toBeNull();
    expect(peakTempCard(null, fmt)).toBeNull();
  });
});

describe('appPeakCard', () => {
  const app = (name: string, max: number) => ({ name, avg: max / 4, max, points: [] });
  it('names the app with the highest peak share', () => {
    const card = appPeakCard([app('Chrome', 40), app('Unity', 74), app('Tiny', 0.2)], fmt);
    expect(card).toMatchObject({ value: '74%', detailParams: { app: 'Unity' } });
    expect(card?.target).toMatchObject({ place: 'monitoring', with: { sub: 'cpu', app: 'Unity' } });
  });
  it('is hidden when nothing peaked, or there is no data', () => {
    expect(appPeakCard([app('Tiny', 0.2)], fmt)).toBeNull();
    expect(appPeakCard([], fmt)).toBeNull();
    expect(appPeakCard(null, fmt)).toBeNull();
  });
});

describe('busiestHourCard', () => {
  const day = (hours: Record<number, number>) => ({ date: '2026-12-10', totalMs: 0, pickups: 0, apps: [], hourlyMs: Array.from({ length: 24 }, (_, h) => hours[h] ?? 0) });
  it('picks the hour in which the most session time starts, across the days', () => {
    const card = busiestHourCard([day({ 21: 3 * HOUR, 9: HOUR }), day({ 21: 2 * HOUR })], fmt);
    expect(card?.value).toBe('9 PM');
    expect(card?.detailKey).toBe('wingman.home.card.busiestHour.detail');
    expect(card?.detailParams).toEqual({});
  });
  it('is hidden with no screen time', () => {
    expect(busiestHourCard([day({})], fmt)).toBeNull();
    expect(busiestHourCard([], fmt)).toBeNull();
  });
});

describe('session cards', () => {
  const from = NOW - 7 * DAY;
  it('shows the longest session, clipped to the week', () => {
    const card = longestSessionCard([play('Doom', NOW - 5 * HOUR, 2), play('Halo', NOW - 3 * DAY, 6.2), play('Old', from - 3 * DAY, 30)], from, NOW, fmt);
    expect(card).toMatchObject({ value: '6h 12m', detailParams: { game: 'Halo' }, target: { place: 'frames', with: { game: 'Halo' } } });
  });
  it('shows time played and the average FPS of the most played game, or no FPS', () => {
    expect(mostPlayedCard([play('Doom', NOW - 5 * HOUR, 2, 120)], from, NOW, fmt)).toMatchObject({ value: '2h 0m', detailKey: 'wingman.home.card.mostPlayed.detail', detailParams: { game: 'Doom', fps: '120' } });
    expect(mostPlayedCard([play('Doom', NOW - 5 * HOUR, 2, 0)], from, NOW, fmt)).toMatchObject({ detailKey: 'wingman.home.card.mostPlayed.detailNoFps', detailParams: { game: 'Doom' } });
  });
  it('are hidden with no play', () => {
    expect(longestSessionCard([], from, NOW, fmt)).toBeNull();
    expect(mostPlayedCard([], from, NOW, fmt)).toBeNull();
  });
});

describe('activeDayCard', () => {
  it('names the weekday with the most screen time', () => {
    const card = activeDayCard([{ date: '2026-12-08', totalMs: 2 * HOUR, pickups: 1 }, { date: '2026-12-10', totalMs: 9 * HOUR, pickups: 4 }, { date: '2026-12-09', totalMs: 0, pickups: 0 }], fmt);
    expect(card).toMatchObject({ value: 'Thursday', detailParams: { duration: '9h 0m' } });
  });
  it('is hidden with no screen time', () => {
    expect(activeDayCard([{ date: '2026-12-08', totalMs: 0, pickups: 0 }], fmt)).toBeNull();
    expect(activeDayCard([], fmt)).toBeNull();
  });
});

describe('guardCard', () => {
  const guard = (endedAtUtcMs: number | null) => ({ lastTrip: { atUtcMs: NOW - HOUR, peakC: 96, reason: 'limit', escalated: false, endedAtUtcMs } }) as unknown as GuardResponse;
  it('shows a handled trip and hides one still active', () => {
    expect(guardCard(guard(NOW), NOW, fmt)).toMatchObject({ value: '96°C', target: { place: 'cooling' } });
    expect(guardCard(guard(null), NOW, fmt)).toBeNull();
    expect(guardCard(null, NOW, fmt)).toBeNull();
  });
});

describe('stabilityCard', () => {
  const sys = (over: Partial<DiagnosticsSystemResponse['counts30d']> = {}, supported = true): DiagnosticsSystemResponse =>
    ({ supported, pnpProblems: [], counts30d: { whea: 0, bugchecks: 0, dirtyShutdowns: 0, diskErrors: 0, tdrs: 0, appCrashes: 0, ...over } });
  it('reports zero as a clean result and a total otherwise', () => {
    expect(stabilityCard(sys(), fmt)).toMatchObject({ value: '0', detailKey: 'wingman.home.card.stability.detailClean' });
    expect(stabilityCard(sys({ appCrashes: 3, whea: 1 }), fmt)).toMatchObject({ value: '4', detailKey: 'wingman.home.card.stability.detail' });
  });
  it('is hidden when unsupported or missing', () => {
    expect(stabilityCard(sys({}, false), fmt)).toBeNull();
    expect(stabilityCard(null, fmt)).toBeNull();
  });
});

describe('powerOnCard', () => {
  const drive = (name: string, powerOnHours: number | null) => ({ id: name, name, serial: '', bus: 'nvme', sizeBytes: null, temperatureC: null, powerOnHours, powerCycles: null, healthPercent: null, status: 'good', statusReasons: [], attributes: [], nvme: null }) as DiagnosticsSmartResponse['drives'][number];
  it('shows the drive with the most power-on time in days', () => {
    expect(powerOnCard({ supported: true, drives: [drive('A', 1000), drive('B', 9840), drive('C', null)] }, fmt)).toMatchObject({ value: '410 days', detailParams: { drive: 'B' } });
  });
  it('is hidden with no readings', () => {
    expect(powerOnCard({ supported: true, drives: [drive('A', null), drive('B', 3)] }, fmt)).toBeNull();
    expect(powerOnCard({ supported: false, drives: [] }, fmt)).toBeNull();
    expect(powerOnCard(null, fmt)).toBeNull();
  });
});

describe('buildHomeCards', () => {
  const full = (): HomeInputs => ({
    ...EMPTY_HOME_INPUTS,
    nowMs: NOW,
    fromMs: NOW - 7 * DAY,
    apps: [{ name: 'Unity', avg: 20, max: 74, points: [] }],
    temps: temps({ series: [{ id: 'cpu', kind: 'cpu', name: 'CPU', points: [{ t: NOW - DAY, avg: 80, max: 90 }] }], episodes: [episode(NOW - DAY, NOW - DAY + 1000)] }),
    sessions: [play('Doom', NOW - 5 * HOUR, 2)],
    days: [{ date: '2026-12-10', totalMs: HOUR, pickups: 1, apps: [], hourlyMs: Array.from({ length: 24 }, (_, h) => (h === 21 ? HOUR : 0)) }],
    range: [{ date: '2026-12-10', totalMs: HOUR, pickups: 1 }],
    system: { supported: true, pnpProblems: [], counts30d: { whea: 0, bugchecks: 0, dirtyShutdowns: 0, diskErrors: 0, tdrs: 0, appCrashes: 0 } },
  });
  it('shows exactly the six most interesting cards that have data, in order', () => {
    const cards = buildHomeCards(full(), fmt);
    expect(HOME_CARD_COUNT).toBe(6);
    expect(cards.map(c => c.id)).toEqual(['hotApp', 'appPeak', 'peakTemp', 'busiestHour', 'longestSession', 'mostPlayed']);
  });
  it('lets later cards step up when earlier ones have no data', () => {
    const inputs = { ...full(), temps: null, apps: null, sessions: [] };
    expect(buildHomeCards(inputs, fmt).map(c => c.id)).toEqual(['busiestHour', 'activeDay', 'stability']);
  });
  it('is empty when no source has data', () => {
    expect(buildHomeCards(EMPTY_HOME_INPUTS, fmt)).toEqual([]);
  });
});

describe('localDateKey', () => {
  it('formats the local calendar day', () => {
    expect(localDateKey(new Date(2026, 0, 5, 23, 30).getTime())).toBe('2026-01-05');
  });
});

describe('weekDayKeys', () => {
  // The days around the US and EU daylight saving changes, at an hour that a 24 hour step would land on the wrong day.
  const seven = (y: number, m: number, d: number) =>
    Array.from({ length: 7 }, (_, i) => { const x = new Date(Date.UTC(y, m, d - i)); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(x.getUTCDate()).padStart(2, '0')}`; });
  it('lists seven consecutive calendar days across a spring-forward change', () => {
    for (const [m, d] of [[2, 10], [2, 29], [2, 30], [3, 1]]) {
      for (const hour of [0, 0.5, 23.5]) {
        expect(weekDayKeys(new Date(2026, m, d, 0, hour * 60).getTime())).toEqual(seven(2026, m, d));
      }
    }
  });
  it('lists seven consecutive calendar days across a fall-back change', () => {
    for (const [m, d] of [[10, 2], [10, 3], [9, 25], [9, 26]]) {
      for (const hour of [0, 0.5, 23.5]) {
        expect(weekDayKeys(new Date(2026, m, d, 0, hour * 60).getTime())).toEqual(seven(2026, m, d));
      }
    }
  });
  it('matches the screen time day key of the same day', () => {
    const ms = new Date(2026, 0, 5, 23, 30).getTime();
    expect(weekDayKeys(ms)[0]).toBe(localDateKey(ms));
  });
});

describe('exampleContext', () => {
  const base = (): HomeInputs => ({
    ...EMPTY_HOME_INPUTS,
    nowMs: NOW,
    fromMs: NOW - 7 * DAY,
    apps: [{ name: 'Steady', avg: 40, max: 50, points: [] }, { name: 'Spiky', avg: 5, max: 90, points: [] }],
    temps: temps({
      series: [{ id: 'gpu', kind: 'gpu', name: 'GPU', points: [{ t: NOW, avg: 80, max: 88 }] }],
      episodes: [{ ...episode(NOW - HOUR, NOW), kind: 'gpu' }],
    }),
    sessions: [play('Doom', NOW - 30 * HOUR, 2), play('Halo', NOW - 20 * HOUR, 4)],
  });
  it('names the same app the card shows (highest peak), the most played game and the hot part', () => {
    expect(exampleContext(base())).toEqual({ topApp: 'Spiky', hottestPart: 'GPU', topGame: 'Halo' });
    expect(buildHomeCards(base(), fmt).find(c => c.id === 'appPeak')?.detailParams.app).toBe('Spiky');
  });
  it('picks the top game by clipped time in the week, not raw session length', () => {
    const inputs = { ...base(), sessions: [play('Old', NOW - 7 * DAY - 10 * HOUR, 12), play('Doom', NOW - 30 * HOUR, 3)] };
    expect(exampleContext(inputs).topGame).toBe('Doom');
  });
  it('calls a part hot only when it crossed its threshold (an episode of that kind exists)', () => {
    expect(exampleContext({ ...base(), temps: { ...base().temps!, episodes: [] } }).hottestPart).toBeNull();
    expect(exampleContext({ ...base(), temps: { ...base().temps!, episodes: [{ ...episode(NOW - HOUR, NOW), kind: 'cpu' }] } }).hottestPart).toBeNull();
  });
  it('is all null with no data', () => {
    expect(exampleContext(EMPTY_HOME_INPUTS)).toEqual({ topApp: null, hottestPart: null, topGame: null });
  });
});
