import { describe, expect, it } from 'vitest';
import { buildHero, cleanupOutcome, type HeroInput } from './heroModel';
import { FIXTURE_FINDINGS, FIXTURE_ITEMS } from './scan/scanFixtures';
import type { ScanFindings } from '../../../api/wingmanScan';

const input = (over: Partial<HeroInput> = {}): HeroInput => ({ findings: FIXTURE_FINDINGS, running: false, progress: null, ...over });
const cleared: ScanFindings = { ...FIXTURE_FINDINGS, items: FIXTURE_ITEMS.map(i => ({ ...i, recommended: undefined })) };
const withState = (state: ScanItem['explainState'], reason?: string): ScanFindings => ({ ...cleared, items: cleared.items.map(i => ({ ...i, explainState: state, explainReason: reason ?? null })) });
const hero = (over: Partial<HeroInput> = {}) => buildHero(input(over))!;

describe('buildHero', () => {
  it('leads with what to clean up and what it gives back, from the recommended items only', () => {
    expect(hero()).toMatchObject({ kind: 'attention', tone: 'warn', count: 3, undo: 'restore', checkedMs: FIXTURE_FINDINGS.lastScanUtcMs });
    expect(hero().gives.map(g => g.id)).toEqual(['mem', 'disk', 'startup']);
  });

  it('says "slowing your PC down" only when something recommended gives back memory or startup', () => {
    expect(hero().impact).toBe(true);
    const diskOnly: ScanFindings = { ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, memMb: 0, startupEnabled: false })) };
    expect(hero({ findings: diskOnly })).toMatchObject({ kind: 'attention', impact: false });
  });

  it('is clear for the apps only when nothing is recommended and they were judged', () => {
    expect(hero({ findings: cleared })).toMatchObject({ kind: 'clear', tone: 'good', count: 9 });
  });

  it('shows a running scan first, with its progress', () => {
    expect(hero({ running: true, progress: 0.4 })).toMatchObject({ kind: 'checking', progress: 0.4 });
  });

  it('asks for the first check when the scan has never finished', () => {
    expect(hero({ findings: { ...FIXTURE_FINDINGS, lastScanUtcMs: 0 } }).kind).toBe('never');
  });

  it('has no hero without usable scan data', () => {
    expect(buildHero(input({ findings: null }))).toBeNull();
    expect(buildHero(input({ findings: { ...FIXTURE_FINDINGS, supported: false } }))).toBeNull();
  });

  it('gives no verdict when the apps were not judged', () => {
    expect(hero({ findings: withState('unavailable', 'not-entitled') }).kind).toBe('locked');
    expect(hero({ findings: withState('pending', 'queued') })).toMatchObject({ kind: 'looking', unjudged: 9 });
    expect(hero({ findings: withState('explained') }).kind).toBe('clear');
    expect(hero({ findings: withState(undefined) }).kind).toBe('clear');
  });

  it('counts not-entitled and pending apps together, so a mixed share still gets no verdict', () => {
    const mixed: ScanFindings = { ...cleared, items: cleared.items.map((i, n) => (n < 4 ? { ...i, explainState: 'unavailable' as const, explainReason: 'not-entitled' } : n < 6 ? { ...i, explainState: 'pending' as const, explainReason: 'queued' } : i)) };
    expect(hero({ findings: mixed })).toMatchObject({ kind: 'locked' });
    const pendingHeavy: ScanFindings = { ...cleared, items: cleared.items.map((i, n) => (n < 1 ? { ...i, explainState: 'unavailable' as const, explainReason: 'not-entitled' } : n < 5 ? { ...i, explainState: 'pending' as const, explainReason: 'queued' } : i)) };
    expect(hero({ findings: pendingHeavy })).toMatchObject({ kind: 'looking', unjudged: 5 });
  });
});

describe('cleanupOutcome and the hero', () => {
  const job = (statuses: string[], extra: object = {}) => ({ state: 'done' as const, actions: statuses.map((status, i) => ({ key: `k${i}`, action: 'uninstall' as const, status: status as 'done', ...extra })) });

  it('reports a running job as cleaning', () => {
    const outcome = cleanupOutcome({ state: 'running', actions: [{ key: 'a', action: 'uninstall', status: 'running' }] });
    expect(outcome).toMatchObject({ running: true, done: 0, removal: true });
    expect(hero({ cleanup: outcome })).toMatchObject({ kind: 'cleaning', removal: true });
  });

  it('does not show a lost job as running or as an outcome', () => {
    const lost = cleanupOutcome({ state: 'running', actions: [{ key: 'a', action: 'uninstall', status: 'running' }] }, true);
    expect(lost).toBeNull();
    expect(hero({ cleanup: lost }).kind).toBe('attention');
  });

  it('is a neutral partial outcome when some steps failed', () => {
    const partial = hero({ cleanup: cleanupOutcome(job(['done', 'done', 'failed'])) });
    expect(partial).toMatchObject({ kind: 'cleanedPartial', tone: 'info', count: 2, failed: 1 });
  });

  it('is not an outcome yet while a step waits on the user', () => {
    expect(hero({ cleanup: cleanupOutcome(job(['done', 'needs-user'])) }).kind).toBe('attention');
  });

  it('shows what a finished job measurably freed, adding up only the steps that finished', () => {
    const outcome = cleanupOutcome({
      state: 'done',
      actions: [
        { key: 'a', action: 'uninstall', status: 'done', freedMemMb: 917, freedDiskMb: 14_336 },
        { key: 'b', action: 'uninstall', status: 'failed', freedMemMb: 500 },
      ],
    });
    const result = hero({ cleanup: outcome });
    expect(result).toMatchObject({ kind: 'cleanedPartial', gives: [{ id: 'mem', value: 917 }, { id: 'disk', value: 14_336 }] });
  });

  it('claims no amount when nothing was measured', () => {
    expect(hero({ cleanup: cleanupOutcome(job(['done'])) })).toMatchObject({ kind: 'cleaned', gives: [] });
  });

  it('falls back to the normal verdict when no step finished, and when there is no job', () => {
    expect(hero({ cleanup: cleanupOutcome(job(['failed'])) }).kind).toBe('attention');
    expect(cleanupOutcome(null)).toBeNull();
    expect(hero({ cleanup: null }).kind).toBe('attention');
  });
});
