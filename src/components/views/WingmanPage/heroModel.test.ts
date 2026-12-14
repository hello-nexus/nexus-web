import { describe, expect, it } from 'vitest';
import { buildHero, type HeroInput } from './heroModel';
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
