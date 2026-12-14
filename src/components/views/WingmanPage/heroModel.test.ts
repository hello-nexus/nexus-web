import { describe, expect, it } from 'vitest';
import { buildHero, cleanupOutcome, type HeroInput } from './heroModel';
import { FIXTURE_FINDINGS, FIXTURE_ITEMS } from './scan/scanFixtures';
import type { ScanFindings } from '../../../api/wingmanScan';

const input = (over: Partial<HeroInput> = {}): HeroInput => ({ source: 'ready', findings: FIXTURE_FINDINGS, running: false, progress: null, watchCount: 0, hasGood: false, inputsReady: true, scope: 'home', ...over });
const cleared: ScanFindings = { ...FIXTURE_FINDINGS, items: FIXTURE_ITEMS.map(i => ({ ...i, recommended: undefined })) };

const withState = (state: ScanItem['explainState'], reason?: string): ScanFindings => ({ ...cleared, items: cleared.items.map(i => ({ ...i, explainState: state, explainReason: reason ?? null })) });

describe('buildHero', () => {
  it('leads with what to clean up and what it gives back, from the recommended items only', () => {
    const hero = buildHero(input());
    expect(hero).toMatchObject({ kind: 'attention', tone: 'warn', count: 3, undo: 'restore', checkedMs: FIXTURE_FINDINGS.lastScanUtcMs });
    expect(hero.gives.map(g => g.id)).toEqual(['mem', 'disk', 'startup']);
  });

  it('says "slowing your PC down" only when something recommended gives back memory or startup', () => {
    expect(buildHero(input()).impact).toBe(true);
    const diskOnly: ScanFindings = { ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, memMb: 0, startupEnabled: false })) };
    expect(buildHero(input({ findings: diskOnly }))).toMatchObject({ kind: 'attention', impact: false });
  });

  it('says the PC is in good shape only with a scan verdict, loaded inputs and a good sign', () => {
    expect(buildHero(input({ findings: cleared, hasGood: true }))).toMatchObject({ kind: 'clear', tone: 'good', count: 9, scoped: false });
  });

  it('scopes the verdict to the apps when nothing else read good', () => {
    expect(buildHero(input({ findings: cleared }))).toMatchObject({ kind: 'clear', scoped: true });
  });

  it('keeps the Scan tab verdict about the apps only, without waiting for the other inputs', () => {
    expect(buildHero(input({ findings: cleared, hasGood: true, inputsReady: false, scope: 'scan' }))).toMatchObject({ kind: 'clear', scoped: true });
  });

  it('stays neutral until the checkup inputs settle, so a good verdict cannot flip', () => {
    expect(buildHero(input({ findings: cleared, hasGood: true, inputsReady: false })).kind).toBe('loading');
  });

  it('turns amber for a worry outside the scan, and never claims good shape over it', () => {
    expect(buildHero(input({ findings: cleared, watchCount: 2 }))).toMatchObject({ kind: 'watch', tone: 'warn', count: 2 });
  });

  it('shows a running scan first, with its progress', () => {
    expect(buildHero(input({ running: true, progress: 0.4 }))).toMatchObject({ kind: 'checking', progress: 0.4 });
  });

  it('asks for the first check when the scan has never finished', () => {
    expect(buildHero(input({ findings: { ...FIXTURE_FINDINGS, lastScanUtcMs: 0 } })).kind).toBe('never');
  });

  it('makes no claim while the findings load, the service is offline, or the read failed', () => {
    expect(buildHero(input({ findings: null, source: 'loading' })).kind).toBe('loading');
    expect(buildHero(input({ findings: null, source: 'offline' })).kind).toBe('offline');
    expect(buildHero(input({ findings: null, source: 'failed' })).kind).toBe('failed');
  });

  it('shows no scan hero when this service has no scan, and never claims good shape from the update row alone', () => {
    expect(buildHero(input({ findings: null, source: 'unsupported', hasGood: true })).kind).toBe('none');
    expect(buildHero(input({ findings: { ...FIXTURE_FINDINGS, supported: false }, source: 'unsupported' })).kind).toBe('none');
    expect(buildHero(input({ findings: null, source: 'unsupported', watchCount: 1 })).kind).toBe('watch');
  });

  it('gives no verdict when the apps were not weighed', () => {
    expect(buildHero(input({ findings: withState('unavailable', 'not-entitled'), hasGood: true })).kind).toBe('locked');
    expect(buildHero(input({ findings: withState('pending', 'queued'), hasGood: true })).kind).toBe('looking');
    expect(buildHero(input({ findings: withState('explained'), hasGood: true })).kind).toBe('clear');
    expect(buildHero(input({ findings: withState(undefined), hasGood: true })).kind).toBe('clear');
  });
});

describe('cleanupOutcome and the hero', () => {
  const job = (statuses: string[], extra: object = {}) => ({ state: 'done' as const, actions: statuses.map((status, i) => ({ key: `k${i}`, action: 'uninstall' as const, status: status as 'done', ...extra })) });

  it('reports a running job as cleaning', () => {
    const outcome = cleanupOutcome({ state: 'running', actions: [{ key: 'a', action: 'uninstall', status: 'running' }] });
    expect(outcome).toMatchObject({ running: true, done: 0, removal: true });
    expect(buildHero(input({ cleanup: outcome }))).toMatchObject({ kind: 'cleaning', removal: true });
  });

  it('does not show a lost job as running or as an outcome', () => {
    const lost = cleanupOutcome({ state: 'running', actions: [{ key: 'a', action: 'uninstall', status: 'running' }] }, true);
    expect(lost).toBeNull();
    expect(buildHero(input({ cleanup: lost })).kind).toBe('attention');
  });

  it('is a neutral partial outcome when some steps failed', () => {
    const hero = buildHero(input({ cleanup: cleanupOutcome(job(['done', 'done', 'failed'])) }));
    expect(hero).toMatchObject({ kind: 'cleanedPartial', tone: 'info', count: 2, failed: 1 });
  });

  it('is not an outcome yet while a step waits on the user', () => {
    expect(buildHero(input({ cleanup: cleanupOutcome(job(['done', 'needs-user'])) })).kind).toBe('attention');
  });

  it('shows what a finished job measurably freed, adding up only the steps that finished', () => {
    const outcome = cleanupOutcome({
      state: 'done',
      actions: [
        { key: 'a', action: 'uninstall', status: 'done', freedMemMb: 917, freedDiskMb: 14_336 },
        { key: 'b', action: 'uninstall', status: 'failed', freedMemMb: 500 },
      ],
    });
    const hero = buildHero(input({ cleanup: outcome }));
    expect(hero).toMatchObject({ kind: 'cleanedPartial', gives: [{ id: 'mem', value: 917 }, { id: 'disk', value: 14_336 }] });
  });

  it('claims no amount when nothing was measured', () => {
    expect(buildHero(input({ cleanup: cleanupOutcome(job(['done'])) }))).toMatchObject({ kind: 'cleaned', gives: [] });
  });

  it('falls back to the normal verdict when no step finished, and when there is no job', () => {
    expect(buildHero(input({ cleanup: cleanupOutcome(job(['failed'])) })).kind).toBe('attention');
    expect(cleanupOutcome(null)).toBeNull();
    expect(buildHero(input({ cleanup: null })).kind).toBe('attention');
  });
});
