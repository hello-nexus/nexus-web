import { describe, expect, it, vi } from 'vitest';
import type { MetricHistoryFetchResult, MetricHistoryQuery } from '../../../../api/monitoringHistory';
import { unpackMonitoring } from '../../../../reportViewer/historyPack';
import { FINEST_MAX_POINTS, TOP_OTHER_APPS, fetchSessionMonitoring, trimApps, type SessionMonitoringDeps } from './sessionMonitoring';

const FROM = 1_000_000;
const TO = 4_600_000;
const pts = (n = 3) => Array.from({ length: n }, (_, i) => ({ t: FROM + i * 1000, avg: 10 + i, max: 12 + i }));

const ok = (series: MetricHistoryFetchResult['data'] extends infer D ? (D extends { series: infer S } ? S : never) : never, step = 2): MetricHistoryFetchResult =>
  ({ data: { supported: true, retentionDays: 7, stepSeconds: step, series }, mocked: false, unsupported: false });

function deps(over: Partial<SessionMonitoringDeps> = {}) {
  const history = vi.fn(async (q: MetricHistoryQuery) => {
    const wanted = (q.series ?? '').split(',');
    const all = [
      { id: 'cpu', kind: 'cpu' as const, name: 'CPU Total', points: pts() },
      { id: 'cpu-temp', kind: 'cpu-temp' as const, name: 'CPU Package DESKTOP-ABC123', points: pts() },
      { id: 'memory', kind: 'memory' as const, name: 'Memory', points: pts() },
      { id: 'fps', kind: 'fps' as const, name: 'FPS', points: pts() },
      { id: 'fan:f1', kind: 'fan' as const, name: 'CPU Fan DESKTOP-ABC123', points: pts() },
    ];
    return ok(all.filter(s => wanted.includes(s.id) || wanted.includes(s.kind)));
  });
  const apps = vi.fn(async () => ({
    data: { supported: true, apps: [{ name: 'game.exe', avg: 1, max: 2, points: [{ t: FROM, avg: 1 }] }, { name: 'C:\\Users\\bob\\x.exe', avg: 1, max: 1, points: [] }] },
    mocked: false, unsupported: false,
  }));
  const sessions = vi.fn(async () => ({ sessions: [{ id: 's', gameKey: 'steam:1', name: 'G', store: 'steam', startedUtcMs: FROM, endedUtcMs: TO, avgFps: 100 }] }));
  const fans = vi.fn(async () => ({ channels: [{ seriesId: 'f1', role: 'cpu', name: 'CPU Fan' }, { seriesId: 'f2', role: 'none', name: 'Case' }] }) as never);
  const processInfo = vi.fn(async (name: string) => ({
    data: { supported: true, name, path: 'C:\\Users\\bob\\game.exe', instanceCount: 1, sha256: 'abc', version: '1.2', description: 'Game', publisher: 'Acme DESKTOP-ABC123' },
    mocked: false, unsupported: false,
  }));
  return { history, apps, sessions, fans, processInfo, ...over } as SessionMonitoringDeps & { history: typeof history; apps: typeof apps; sessions: typeof sessions };
}

const load = async (...args: Parameters<typeof fetchSessionMonitoring>) => {
  const packed = await fetchSessionMonitoring(...args);
  return packed && unpackMonitoring(packed);
};

const app = (name: string, avg: number) => ({ name, avg, max: avg, points: [{ t: FROM, avg }] });

describe('trimApps', () => {
  const apps = [app('chrome', 40), app('Cyberpunk2077.exe', 5), app('a', 1), app('b', 2), app('c', 3), app('d', 4), app('e', 6), app('f', 7), app('g', 8)];

  it('keeps the game process and the busiest few others, ranked by the tab metric', () => {
    const names = trimApps(apps, 'Cyberpunk 2077').map(a => a.name);
    expect(names[0]).toBe('Cyberpunk2077.exe');
    expect(names.slice(1)).toEqual(['chrome', 'g', 'f', 'e', 'd']);
    expect(names).toHaveLength(1 + TOP_OTHER_APPS);
  });

  it('keeps a single process for a generic game name, not every process containing it', () => {
    const list = [app('rustdesk', 9), app('TrustedInstaller', 8), app('Rust.exe', 1), app('x1', 7), app('x2', 6), app('x3', 5), app('x4', 4)];
    const names = trimApps(list, 'Rust').map(a => a.name);
    expect(names[0]).toBe('Rust.exe');
    expect(names).toHaveLength(1 + TOP_OTHER_APPS);
  });

  it('keeps only the top others when no process matches the game', () => {
    expect(trimApps(apps, 'Unknown Title')).toHaveLength(TOP_OTHER_APPS);
  });
});

describe('fetchSessionMonitoring', () => {
  it('embeds no process name beyond the game and the top five others', async () => {
    const many = [app('game.exe', 1), ...Array.from({ length: 12 }, (_, i) => app(`proc${i}`, i))];
    const d = deps({ apps: vi.fn(async () => ({ data: { supported: true, apps: many }, mocked: false, unsupported: false })) });
    const m = await fetchSessionMonitoring(FROM, TO, '', '', 'Game', d);
    const json = JSON.stringify(m);
    const kept = ['game.exe', 'proc11', 'proc10', 'proc9', 'proc8', 'proc7'];
    for (const n of many.map(a => a.name)) expect(json.includes(`"${n}"`)).toBe(kept.includes(n));
  });

  it('flags the game and live foreground apps, and leaves the rest unflagged', async () => {
    const list = [app('game.exe', 1), app('chrome', 9), app('svchost', 8)];
    const d = deps({ apps: vi.fn(async () => ({ data: { supported: true, apps: list }, mocked: false, unsupported: false })) });
    const m = await load(FROM, TO, '', '', 'Game', d, new Map([['chrome', true], ['svchost', false]]));
    expect(Object.fromEntries(m!.apps.cpu!.map(a => [a.name, a.isApp]))).toEqual({ 'game.exe': true, chrome: true, svchost: false });
  });

  it('keeps only version, description and publisher of each listed app, never a path or hash', async () => {
    const m = await load(FROM, TO, 'DESKTOP-ABC123', '', 'Game', deps());
    expect(m!.appInfo!['game.exe']).toEqual({ version: '1.2', description: 'Game', publisher: 'Acme' });
    const json = JSON.stringify(m);
    expect(json).not.toContain('abc');
    expect(json).not.toContain('bob');
  });

  it('asks for exactly the session span at the finest step, with the series each Monitoring tab asks for', async () => {
    const d = deps();
    await load(FROM, TO, 'DESKTOP-ABC123', '', 'Game', d);
    const queries = d.history.mock.calls.map(c => c[0]);
    expect(queries.every(q => q.from === FROM && q.to === TO && q.maxPoints === FINEST_MAX_POINTS)).toBe(true);
    expect(queries.map(q => q.series)).toEqual(['cpu,cpu-temp,fan', 'gpu,gpu-temp,fan', 'memory,mem-temp', 'disk-read,disk-write', 'net-in,net-out', 'fps']);
    expect(d.sessions).toHaveBeenCalledWith(FROM, TO, 5000);
    expect(d.apps.mock.calls.map(c => (c[0] as { series: string }).series)).toEqual(['cpu', 'gpu', 'memory', 'storage', 'net']);
  });

  it('keeps the FPS series apart from the tabs and returns the sessions that mask it', async () => {
    const m = await load(FROM, TO, '', '', 'Game', deps());
    expect(m!.fps).toHaveLength(3);
    expect(m!.tabs.cpu!.some(s => s.kind === 'fps')).toBe(false);
    expect(m!.fpsSessions.map(s => s.id)).toEqual(['s']);
    expect(m!.stepSeconds).toBe(2);
  });

  it('holds the fans both device tabs ask for once, out of the tab series', async () => {
    const d = deps();
    const m = await load(FROM, TO, 'DESKTOP-ABC123', '', 'Game', d);
    expect(m!.fans.map(f => f.id)).toEqual(['fan:f1']);
    expect(m!.fans[0].name).not.toContain('DESKTOP-ABC123');
    expect(m!.tabs.cpu!.some(s => s.kind === 'fan')).toBe(false);
  });

  it('leaves out tabs the service had no points for', async () => {
    const m = await load(FROM, TO, '', '', 'Game', deps());
    expect(Object.keys(m!.tabs).sort()).toEqual(['cpu', 'memory']);
    expect(Object.keys(m!.apps).sort()).toEqual(['cpu', 'memory']);
  });

  it('scrubs the PC name from series, app and fan names, and paths from app names', async () => {
    const m = await load(FROM, TO, 'DESKTOP-ABC123', '', 'Game', deps());
    const json = JSON.stringify(m);
    expect(json).not.toContain('DESKTOP-ABC123');
    expect(json).not.toContain('bob');
    expect(m!.apps.cpu!.map(a => a.name)).toEqual(['game.exe']);
    expect(m!.fanRoles).toEqual([{ id: 'fan:f1', role: 'cpu', name: 'CPU Fan' }]);
  });

  it('never embeds a mocked answer', async () => {
    const d = deps({ history: vi.fn(async () => ({ ...ok([{ id: 'cpu', kind: 'cpu', name: 'CPU', points: pts() }]), mocked: true })) });
    expect(await load(FROM, TO, '', '', 'Game', d)).toBeNull();
  });

  it('is null when the service holds no history for the span', async () => {
    const d = deps({ history: vi.fn(async () => ({ data: null, mocked: false, unsupported: true })) });
    expect(await load(FROM, TO, '', '', 'Game', d)).toBeNull();
  });

  it('still exports without Cooling', async () => {
    const m = await load(FROM, TO, '', '', 'Game', deps({ fans: vi.fn(async () => { throw new Error('down'); }) as never }));
    expect(m!.fanRoles).toEqual([]);
  });
});
