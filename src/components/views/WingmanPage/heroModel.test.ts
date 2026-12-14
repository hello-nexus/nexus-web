import { describe, expect, it } from 'vitest';
import { buildHero, cleanupOutcome, type HeroInput } from './heroModel';
import { FIXTURE_FINDINGS, FIXTURE_ITEMS } from './scan/scanFixtures';
import type { ScanFindings } from '../../../api/wingmanScan';

const input = (over: Partial<HeroInput> = {}): HeroInput => ({ findings: FIXTURE_FINDINGS, loading: false, running: false, progress: null, watchCount: 0, hasGood: false, ...over });
const cleared: ScanFindings = { ...FIXTURE_FINDINGS, items: FIXTURE_ITEMS.map(i => ({ ...i, recommended: undefined })) };

describe('buildHero', () => {
  it('leads with what to clean up and what it gives back, from the recommended items only', () => {
    const hero = buildHero(input());
    expect(hero).toMatchObject({ kind: 'attention', tone: 'warn', count: 3, undo: 'restore', checkedMs: FIXTURE_FINDINGS.lastScanUtcMs });
    expect(hero.gives.map(g => g.id)).toEqual(['mem', 'disk', 'startup']);
  });

  it('says the PC is in good shape when nothing is recommended and nothing else needs a look', () => {
    expect(buildHero(input({ findings: cleared }))).toMatchObject({ kind: 'clear', tone: 'good', count: 9 });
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

  it('without scan data, claims good shape only from another good row', () => {
    expect(buildHero(input({ findings: null })).kind).toBe('ready');
    expect(buildHero(input({ findings: null, hasGood: true })).kind).toBe('clear');
    expect(buildHero(input({ findings: { ...FIXTURE_FINDINGS, supported: false }, hasGood: true })).checkedMs).toBeNull();
  });

  it('checks while the findings load', () => {
    expect(buildHero(input({ findings: null, loading: true })).kind).toBe('checking');
  });
});

describe('cleanupOutcome and the hero', () => {
  const job = (statuses: string[], extra: object = {}) => ({ state: 'done' as const, actions: statuses.map((status, i) => ({ key: `k${i}`, action: 'uninstall' as const, status: status as 'done', ...extra })) });

  it('reports a running job as cleaning', () => {
    const outcome = cleanupOutcome({ state: 'running', actions: [{ key: 'a', action: 'uninstall', status: 'running' }] });
    expect(outcome).toMatchObject({ running: true, done: 0 });
    expect(buildHero(input({ cleanup: outcome })).kind).toBe('cleaning');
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
    expect(hero).toMatchObject({ kind: 'cleaned', tone: 'good', gives: [{ id: 'mem', value: 917 }, { id: 'disk', value: 14_336 }] });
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
