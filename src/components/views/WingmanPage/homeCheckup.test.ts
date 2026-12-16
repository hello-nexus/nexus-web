import { describe, expect, it } from 'vitest';
import { buildCheckup } from './homeCheckup';
import { EMPTY_HOME_INPUTS, type HomeInputs } from './homeInsights';
import { FIXTURE_FINDINGS } from './scan/scanFixtures';

const NOW = 1_800_000_000_000;
const temps = (episodes: number): HomeInputs['temps'] => ({
  supported: true, bucketMinutes: 5, retentionDays: 30,
  episodes: Array.from({ length: episodes }, () => ({ componentId: 'gpu', kind: 'gpu', name: 'GPU', startUtc: '', endUtc: '', peakC: 95, thresholdC: 90 })),
  series: [{ id: 'gpu', kind: 'gpu', name: 'GPU', points: [{ t: NOW, avg: 60, max: 70 }] }],
}) as HomeInputs['temps'];
const system = (crashes: number, over: object = {}): HomeInputs['system'] => ({ supported: true, pnpProblems: [], counts30d: { whea: 0, bugchecks: crashes, dirtyShutdowns: 0, diskErrors: 0, tdrs: 0, appCrashes: 0, ...over } }) as HomeInputs['system'];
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

  it('shows only an informational apps line before the first check, and while a scan runs', () => {
    expect(buildCheckup({ ...FIXTURE_FINDINGS, lastScanUtcMs: 0 }, EMPTY_HOME_INPUTS)).toMatchObject([{ id: 'apps', state: 'info' }]);
    expect(buildCheckup(FIXTURE_FINDINGS, EMPTY_HOME_INPUTS, true).find(r => r.id === 'apps')).toMatchObject({ id: 'apps', state: 'info', detailKey: 'wingman.hero.checking.title' });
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

  it('warns on blue screens and unexpected shutdowns only, not app crashes or corrected hardware errors', () => {
    const noisy = buildCheckup(null, { ...EMPTY_HOME_INPUTS, system: system(0, { appCrashes: 40, whea: 12, tdrs: 3, diskErrors: 2 }) });
    expect(noisy[0]).toMatchObject({ id: 'stability', state: 'good' });
    expect(buildCheckup(null, { ...EMPTY_HOME_INPUTS, system: system(0, { dirtyShutdowns: 2 }) })[0]).toMatchObject({ state: 'warn', count: 2 });
    expect(buildCheckup(null, { ...EMPTY_HOME_INPUTS, system: system(1, { dirtyShutdowns: 2 }) })[0]).toMatchObject({ state: 'warn', count: 3 });
  });

  it('vouches for the apps only once they were weighed', () => {
    const unweighed: typeof FIXTURE_FINDINGS = { ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined, explainState: 'unavailable' as const, explainReason: 'not-entitled' })) };
    expect(buildCheckup(unweighed, EMPTY_HOME_INPUTS)).toMatchObject([{ id: 'apps', state: 'info', detailKey: 'wingman.hero.locked.title' }]);
    const weighed: typeof FIXTURE_FINDINGS = { ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined })) };
    expect(buildCheckup(weighed, EMPTY_HOME_INPUTS)[0]).toMatchObject({ id: 'apps', state: 'good' });
  });

  it('lists the worth-a-look rows first', () => {
    const rows = buildCheckup(null, { ...EMPTY_HOME_INPUTS, temps: temps(0), system: system(3) });
    expect(ids(rows)).toEqual(['stability', 'temps']);
  });
});

describe('buildCheckup apps row with new findings', () => {
  const clean = { ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined })) };

  it('names the new findings instead of vouching for the apps when nothing is recommended', () => {
    const apps = buildCheckup(clean, EMPTY_HOME_INPUTS, false, 2).find(r => r.id === 'apps')!;
    expect(apps.state).toBe('warn');
    expect(apps.detailKey).toBe('wingman.home.checkup.apps.look');
    expect(apps.params).toEqual({ count: 2 });
  });

  it('keeps the clean-up count when something is recommended, and the vouching line when nothing is new', () => {
    expect(buildCheckup(FIXTURE_FINDINGS, EMPTY_HOME_INPUTS, false, 2).find(r => r.id === 'apps')!.detailKey).toBe('wingman.home.checkup.apps.warn');
    expect(buildCheckup(clean, EMPTY_HOME_INPUTS, false, 0).find(r => r.id === 'apps')!.detailKey).toBe('wingman.home.checkup.apps.good');
  });
});

