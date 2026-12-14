import { describe, expect, it } from 'vitest';
import { buildCheckup, watchCount } from './homeCheckup';
import { EMPTY_HOME_INPUTS, type HomeInputs } from './homeInsights';
import { FIXTURE_FINDINGS } from './scan/scanFixtures';

const NOW = 1_800_000_000_000;
const temps = (episodes: number): HomeInputs['temps'] => ({
  supported: true, bucketMinutes: 5, retentionDays: 30,
  episodes: Array.from({ length: episodes }, () => ({ componentId: 'gpu', kind: 'gpu', name: 'GPU', startUtc: '', endUtc: '', peakC: 95, thresholdC: 90 })),
  series: [{ id: 'gpu', kind: 'gpu', name: 'GPU', points: [{ t: NOW, avg: 60, max: 70 }] }],
}) as HomeInputs['temps'];
const system = (crashes: number): HomeInputs['system'] => ({ supported: true, pnpProblems: [], counts30d: { whea: 0, bugchecks: 0, dirtyShutdowns: 0, diskErrors: 0, tdrs: 0, appCrashes: crashes } }) as HomeInputs['system'];
const smart = (status: string): HomeInputs['smart'] => ({ supported: true, drives: [{ status }] }) as unknown as HomeInputs['smart'];
const update = (over: object): HomeInputs['update'] => ({ lastCheckedUnix: 1, updateAvailable: false, ...over }) as HomeInputs['update'];
const ids = (rows: { id: string }[]) => rows.map(r => r.id);

describe('buildCheckup', () => {
  it('has no rows when nothing was read', () => {
    expect(buildCheckup(null, EMPTY_HOME_INPUTS)).toEqual([]);
  });

  it('turns the scan into an apps row and a startup row, with what could be turned off', () => {
    const rows = buildCheckup(FIXTURE_FINDINGS, EMPTY_HOME_INPUTS);
    const apps = rows.find(r => r.id === 'apps')!;
    expect(apps.state).toBe('warn');
    expect(apps.target).toBe('scan');
    const startup = rows.find(r => r.id === 'startup')!;
    expect(startup.count).toBeGreaterThan(0);
    expect(startup.params?.off).toBeGreaterThanOrEqual(0);
  });

  it('says the apps are fine with the number checked when nothing is recommended', () => {
    const none = { ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined })) };
    const apps = buildCheckup(none, EMPTY_HOME_INPUTS).find(r => r.id === 'apps')!;
    expect(apps).toMatchObject({ state: 'good', detailKey: 'wingman.home.checkup.apps.good' });
  });

  it('leaves the scan rows out before the first check', () => {
    expect(buildCheckup({ ...FIXTURE_FINDINGS, lastScanUtcMs: 0 }, EMPTY_HOME_INPUTS)).toEqual([]);
  });

  it('reads temperatures, stability and drives from what the page already has', () => {
    const rows = buildCheckup(null, { ...EMPTY_HOME_INPUTS, temps: temps(2), system: system(0), smart: smart('good'), update: null });
    expect(rows.find(r => r.id === 'temps')).toMatchObject({ state: 'warn', count: 2 });
    expect(rows.find(r => r.id === 'stability')).toMatchObject({ state: 'good' });
    expect(rows.find(r => r.id === 'drives')).toMatchObject({ state: 'good' });
  });

  it('leaves temperatures out without readings, and drives out when every status is unknown', () => {
    const empty = { ...temps(0)!, series: [] };
    const rows = buildCheckup(null, { ...EMPTY_HOME_INPUTS, temps: empty, smart: smart('unknown') });
    expect(ids(rows)).toEqual([]);
  });

  it('counts a drive in caution or worse as a worry', () => {
    expect(buildCheckup(null, { ...EMPTY_HOME_INPUTS, smart: smart('caution') })[0]).toMatchObject({ id: 'drives', state: 'warn', count: 1 });
  });

  it('shows an update row only after a successful check', () => {
    expect(ids(buildCheckup(null, { ...EMPTY_HOME_INPUTS, update: update({ lastCheckedUnix: 0 }) }))).toEqual([]);
    expect(ids(buildCheckup(null, { ...EMPTY_HOME_INPUTS, update: update({ lastCheckError: 'offline' }) }))).toEqual([]);
    expect(buildCheckup(null, { ...EMPTY_HOME_INPUTS, update: update({ updateAvailable: true }) })[0]).toMatchObject({ id: 'update', state: 'warn' });
  });

  it('lists the worth-a-look rows first', () => {
    const rows = buildCheckup(null, { ...EMPTY_HOME_INPUTS, temps: temps(0), system: system(3) });
    expect(ids(rows)).toEqual(['stability', 'temps']);
  });
});

describe('watchCount', () => {
  it('counts only the worries about the PC, not an available update or the app clean-up', () => {
    const rows = buildCheckup(FIXTURE_FINDINGS, { ...EMPTY_HOME_INPUTS, temps: temps(1), system: system(0), update: update({ updateAvailable: true }) });
    expect(watchCount(rows)).toBe(1);
  });
});
