import { describe, expect, it } from 'vitest';
import type { ScanFindings } from '../../../../api/wingmanScan';
import { FIXTURE_FINDINGS, FIXTURE_ITEMS } from './scanFixtures';
import {
  canToggleStartup, canUninstall, changesFor, cleanedUpItems, filterItems, flagReasons, codeLine, formatDisk, formatMemory,
  scanCounts, scanHomeFacts, scanPanelState, sortItems, unreviewedFlaggedCount, unseenFlaggedItems, reclaimableTotals, recommendedItems, defaultScanFilter,
  availableActions, cleanupCandidates, giveBack, resolveFilter, rowVerdict, startupItems, topRecommended, undoKind, visibleFilters, cleanupTotals, defaultAction, firstScanPending, groupCandidates, isPreselected, judgement, hasSpeedImpact,
} from './scanUtils';

const names = (items: { name: string }[]) => items.map(i => i.name);
const item = (name: string) => FIXTURE_ITEMS.find(i => i.name === name)!;

describe('filterItems', () => {
  it('Needs attention lists the flagged, present items only', () => {
    expect(names(filterItems(FIXTURE_ITEMS, 'attention')).sort()).toEqual(['HikCentral Lite', 'RtkAudUService', 'SoftLandingRefreshForExpirationTask']);
  });

  it('All excludes items that are gone', () => {
    const all = filterItems(FIXTURE_ITEMS, 'all');
    expect(all).toHaveLength(FIXTURE_ITEMS.length - 1);
    expect(names(all)).not.toContain('Proton VPN');
  });

  it('Clean up lists the recommended items that can take an action', () => {
    expect(names(filterItems(FIXTURE_ITEMS, 'cleanup'))).toEqual(names(recommendedItems(FIXTURE_ITEMS)));
  });

  it('New is what the service marks new, and only while the item is present', () => {
    expect(names(filterItems(FIXTURE_ITEMS, 'new'))).toEqual(['Phone Link']);
    expect(filterItems(FIXTURE_ITEMS.map(i => ({ ...i, status: 'gone' as const })), 'new')).toEqual([]);
  });

  it('Gone and Marked pick by status and by mark', () => {
    expect(names(filterItems(FIXTURE_ITEMS, 'gone'))).toEqual(['Proton VPN']);
    expect(names(filterItems(FIXTURE_ITEMS, 'marked'))).toEqual(['Clipchamp']);
  });
});

describe('flagReasons', () => {
  it('names why an item is flagged and nothing for one that is not', () => {
    expect(flagReasons(item('HikCentral Lite'))).toEqual(['bloat']);
    expect(flagReasons(item('RtkAudUService'))).toEqual(['orphan']);
    expect(flagReasons(item('NZXT CAM'))).toEqual([]);
  });

  it('lists every reason together, in a fixed order', () => {
    const all = { ...item('RtkAudUService'), missingFile: true, runsAsSystem: true, ai: { ...item('HikCentral Lite').ai!, category: 'suspicious' as const } };
    expect(flagReasons(all)).toEqual(['suspicious', 'orphan', 'missingFile', 'unsignedSystem']);
  });

  it('shows no reason for a marked item the service no longer flags', () => {
    expect(flagReasons(item('Clipchamp'))).toEqual([]);
  });
});

describe('scanCounts', () => {
  it('counts explained, flagged, new, gone and marked from present items', () => {
    expect(scanCounts(FIXTURE_FINDINGS)).toEqual({ explained: 6 + 1, flagged: 3, fresh: 1, gone: 1, marked: 1 });
  });

  it('counts a Nexus-owned item as explained without an AI result', () => {
    expect(scanCounts({ ...FIXTURE_FINDINGS, items: [item('Nexus')] }).explained).toBe(1);
  });
});

describe('sortItems', () => {
  it('puts flagged first, then the heaviest memory, then the name', () => {
    expect(names(sortItems(filterItems(FIXTURE_ITEMS, 'all'))).slice(0, 4)).toEqual(['HikCentral Lite', 'RtkAudUService', 'SoftLandingRefreshForExpirationTask', 'RustDesk']);
  });
});

describe('changesFor', () => {
  it('returns one item newest first, or the whole history', () => {
    expect(changesFor(FIXTURE_FINDINGS.changes, 'proton ag|proton vpn').map(c => c.type)).toEqual(['gone', 'uninstalled']);
    expect(changesFor(FIXTURE_FINDINGS.changes)).toHaveLength(5);
    expect(changesFor(FIXTURE_FINDINGS.changes)[0].type).toBe('appeared');
  });
});

describe('cleaned up and memory freed', () => {
  it('counts uninstalled items and items still switched off at startup after a disable', () => {
    const cleaned = names(cleanedUpItems({ ...FIXTURE_FINDINGS, items: FIXTURE_ITEMS.map(i => (i.name === 'RustDesk' ? { ...i, startupEnabled: false } : i)) }));
    expect(cleaned.sort()).toEqual(['Proton VPN', 'RustDesk']);
  });

  it('does not count a startup item that was disabled and then enabled again', () => {
    const findings: ScanFindings = {
      ...FIXTURE_FINDINGS,
      items: FIXTURE_ITEMS.filter(i => i.name === 'RustDesk'),
      changes: [{ tUtcMs: 1, key: 'purslane tech|rustdesk', type: 'startup-disabled' }, { tUtcMs: 2, key: 'purslane tech|rustdesk', type: 'startup-enabled' }],
    };
    expect(cleanedUpItems(findings)).toEqual([]);
  });

  it('counts what was cleaned up and takes freed memory only from the service totals', () => {
    expect(scanHomeFacts(FIXTURE_FINDINGS)).toEqual({ scanned: 9, reclaimable: expect.anything(), explained: 7, flagged: 3, cleaned: 1, reclaimedMemMb: null, reclaimedDiskMb: null, firstScanPending: false });
  });
});

describe('scanPanelState', () => {
  it('tells unsupported, never scanned and ready apart', () => {
    expect(scanPanelState({ ...FIXTURE_FINDINGS, supported: false })).toBe('unsupported');
    expect(scanPanelState({ ...FIXTURE_FINDINGS, lastScanUtcMs: 0 })).toBe('firstRun');
    expect(scanPanelState(FIXTURE_FINDINGS)).toBe('ready');
  });
});

describe('row capabilities', () => {
  it('offers the startup switch for startup entries, tasks and services, but not Nexus or gone items', () => {
    expect(canToggleStartup(item('RustDesk'))).toBe(true);
    expect(canToggleStartup(item('SoftLandingRefreshForExpirationTask'))).toBe(true);
    expect(canToggleStartup(item('Clipchamp'))).toBe(false);
    expect(canToggleStartup(item('Nexus'))).toBe(false);
    expect(canToggleStartup(item('Proton VPN'))).toBe(false);
  });

  it('offers uninstall for an installed app only', () => {
    expect(canUninstall(item('HikCentral Lite'))).toBe(true);
    expect(canUninstall(item('RtkAudUService'))).toBe(false);
    expect(canUninstall(item('Nexus'))).toBe(false);
  });
});

describe('formatMemory and formatDisk', () => {
  it('uses MB below a gigabyte and one-decimal GB above', () => {
    expect(formatMemory(498, 'en-US')).toBe('498 MB');
    expect(formatMemory(1229, 'en-US')).toBe('1.2 GB');
  });

  it('takes the unit text from the locale', () => {
    expect(formatMemory(1229, 'de-DE')).toMatch(/^1,2\sGB$/);
    expect(formatMemory(498, 'fr-FR')).toMatch(/498\s?Mo/);
  });

  it('shows disk in GB with a decimal and TB from a terabyte', () => {
    expect(formatDisk(14_336, 'en-US')).toBe('14 GB');
    expect(formatDisk(512, 'en-US')).toBe('512 MB');
    expect(formatDisk(2_621_440, 'en-US')).toBe('2.5 TB');
  });
});

describe('unreviewedFlaggedCount', () => {
  const flaggedNew = { ...item('Phone Link'), flagged: true };
  const withItems = (...extra: typeof FIXTURE_ITEMS) => ({ ...FIXTURE_FINDINGS, items: [...FIXTURE_ITEMS, ...extra] });

  it('counts flagged items that appeared after the first scan, and not flagged items from the first scan', () => {
    expect(unreviewedFlaggedCount(FIXTURE_FINDINGS)).toBe(0);
    expect(unreviewedFlaggedCount(withItems({ ...flaggedNew, key: 'a' }, { ...flaggedNew, key: 'b' }, { ...flaggedNew, key: 'c' }))).toBe(3);
  });

  it('skips a new item that is not flagged, one that is gone, and one marked and so no longer flagged', () => {
    expect(unreviewedFlaggedCount(withItems({ ...flaggedNew, key: 'a', flagged: false }, { ...flaggedNew, key: 'b', status: 'gone' }))).toBe(0);
  });

  it('is 0 on an unsupported system', () => {
    expect(unreviewedFlaggedCount({ ...withItems({ ...flaggedNew, key: 'a' }), supported: false })).toBe(0);
  });
});

describe('unseen flagged findings', () => {
  const base = { ...item('Phone Link'), flagged: true, isNew: true };
  const withItems = (...extra: typeof FIXTURE_ITEMS) => ({ ...FIXTURE_FINDINGS, items: [...FIXTURE_ITEMS, ...extra] });

  it('counts only flagged present items the service says are unseen, even when they are new', () => {
    const f = withItems({ ...base, key: 'a', unseen: true }, { ...base, key: 'b', unseen: false }, { ...base, key: 'c', unseen: true, flagged: false }, { ...base, key: 'd', unseen: true, status: 'gone' });
    expect(unseenFlaggedItems(f).map(i => i.key)).toEqual(['a']);
    expect(unreviewedFlaggedCount(f)).toBe(1);
  });

  it('falls back to isNew for an item from a service that sends no unseen flag', () => {
    const f = withItems({ ...base, key: 'a', unseen: undefined }, { ...base, key: 'b', unseen: undefined, isNew: false });
    expect(unseenFlaggedItems(f).map(i => i.key)).toEqual(['a']);
  });

  it('leaves out keys already shown this session', () => {
    const f = withItems({ ...base, key: 'a', unseen: true }, { ...base, key: 'b', unseen: true });
    expect(unreviewedFlaggedCount(f, new Set(['a']))).toBe(1);
    expect(unreviewedFlaggedCount(f, new Set(['a', 'b']))).toBe(0);
  });
});

describe('clean-up selection', () => {
  it('offers the actions the service allows, and none for an item a game needs', () => {
    expect(availableActions(item('HikCentral Lite'))).toEqual(['uninstall', 'disable-startup', 'stop']);
    expect(availableActions(item('SoftLandingRefreshForExpirationTask'))).toEqual(['disable-startup']);
    expect(availableActions(item('Razer Game Manager Service 3'))).toEqual([]);
    expect(availableActions(item('Nexus'))).toEqual([]);
    expect(availableActions(item('Proton VPN'))).toEqual([]);
  });

  it('reads the service can flags, store apps and startup-only items included', () => {
    expect(availableActions(item('Clipchamp'))).toEqual(['remove-store-app']);
    expect(availableActions(item('RustDesk'))).toEqual(['uninstall', 'disable-startup']);
    expect(availableActions({ ...item('RustDesk'), canUninstall: false })).toEqual(['disable-startup']);
  });

  it('defaults to the recommended action when it is allowed, else the most thorough one', () => {
    expect(defaultAction(item('HikCentral Lite'))).toBe('uninstall');
    expect(defaultAction(item('NZXT CAM'))).toBe('stop');
    expect(defaultAction({ ...item('HikCentral Lite'), recommended: { action: 'remove-store-app', reasons: [] } })).toBe('uninstall');
    expect(defaultAction(item('Nexus'))).toBeNull();
  });

  it('offers flagged, recommended and removable-category items, never a marked, protected or gone one', () => {
    expect(names(cleanupCandidates(FIXTURE_ITEMS)).sort()).toEqual(['HikCentral Lite', 'NZXT CAM', 'Phone Link', 'RtkAudUService', 'RustDesk', 'SoftLandingRefreshForExpirationTask']);
    expect(names(cleanupCandidates(FIXTURE_ITEMS))).not.toContain('Clipchamp');
    expect(names(cleanupCandidates(FIXTURE_ITEMS))).not.toContain('Razer Game Manager Service 3');
  });

  it('pre-checks only items the service recommends', () => {
    expect(cleanupCandidates(FIXTURE_ITEMS).filter(isPreselected).map(i => i.name).sort()).toEqual(['HikCentral Lite', 'NZXT CAM', 'SoftLandingRefreshForExpirationTask']);
    expect(isPreselected(item('RtkAudUService'))).toBe(false);
  });

  it('groups bloat first, then suspicious and optional, heaviest memory first', () => {
    const groups = groupCandidates(cleanupCandidates(FIXTURE_ITEMS));
    expect(groups.map(g => g.category)).toEqual(['bloat', 'optional', 'unknown', 'driver-hardware']);
    expect(names(groups[1].items)).toEqual(['RustDesk', 'Phone Link']);
    expect(names(groups[0].items)).toEqual(['HikCentral Lite', 'SoftLandingRefreshForExpirationTask']);
  });

  it('totals an estimate from current memory, disk only where an uninstall frees it, and startup entries', () => {
    const picks = [
      { item: item('HikCentral Lite'), action: 'uninstall' as const },
      { item: item('SoftLandingRefreshForExpirationTask'), action: 'disable-startup' as const },
      { item: item('NZXT CAM'), action: 'stop' as const },
    ];
    expect(cleanupTotals(picks)).toEqual({ memMb: 922, diskMb: 14_336, diskKnown: true, startupItems: 2 });
    expect(cleanupTotals([{ item: item('HikCentral Lite'), action: 'stop' }]).diskKnown).toBe(false);
  });

  it('shows the first-scan report once: finished and not reviewed', () => {
    expect(firstScanPending(FIXTURE_FINDINGS)).toBe(false);
    expect(firstScanPending({ ...FIXTURE_FINDINGS, firstScan: { completedUtcMs: 1, reviewed: false } })).toBe(true);
    expect(firstScanPending({ ...FIXTURE_FINDINGS, firstScan: { completedUtcMs: 1, reviewed: true } })).toBe(false);
  });

  it('reports reclaimed totals only from what the service measured', () => {
    const facts = scanHomeFacts({ ...FIXTURE_FINDINGS, reclaimed: { memMb: 1200, diskMb: 0, startupItems: 2, sinceUtcMs: 1 } });
    expect(facts.reclaimedMemMb).toBe(1200);
    expect(facts.reclaimedDiskMb).toBeNull();
  });
});

describe('codeLine', () => {
  const t = (k: string) => k;
  it('maps every code the service can send to its own localized line', () => {
    const codes = ['restore-point-failed', 'refused-protected', 'not-found', 'uninstaller-running', 'uninstaller-refused', 'uninstaller-not-finished', 'nothing-stopped', 'startup-partial', 'store-package-invalid', 'store-remove-failed', 'already-queued', 'cleanup-running', 'scan-running', 'unsupported', 'invalid-request', 'unexpected', 'store-unavailable'];
    for (const code of codes) expect(codeLine(code, t)).toBe(`wingman.scan.code.${code}`);
  });

  it('falls back to the generic line for a missing or unknown code', () => {
    expect(codeLine(undefined, t)).toBe('wingman.scan.code.generic');
    expect(codeLine('future-code', t)).toBe('wingman.scan.code.generic');
  });
});

describe('debloat', () => {
  it('totals only the recommended items, with their default action', () => {
    const r = reclaimableTotals(FIXTURE_FINDINGS.items);
    expect(r?.count).toBe(recommendedItems(FIXTURE_FINDINGS.items).length);
    expect(r?.memMb).toBeGreaterThan(0);
    expect(reclaimableTotals([])).toBeNull();
  });

  it('opens on Clean up for an unreviewed first scan with recommendations, else Needs attention, else All', () => {
    expect(defaultScanFilter({ ...FIXTURE_FINDINGS, firstScan: { completedUtcMs: 1, reviewed: false } })).toBe('cleanup');
    expect(defaultScanFilter(FIXTURE_FINDINGS)).toBe('attention');
    expect(defaultScanFilter({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, flagged: false })) })).toBe('all');
  });
});

const base = FIXTURE_ITEMS.find(i => i.name === 'Phone Link')!;
const plain = { ...base, mark: undefined, flagged: false, isNew: false, recommended: undefined, ai: undefined, status: 'present' as const };

describe('rowVerdict', () => {
  it('picks one plain verdict, strongest first', () => {
    expect(rowVerdict({ ...plain, status: 'gone' })).toBe('gone');
    expect(rowVerdict({ ...plain, ai: { ...(base.ai ?? ({} as never)), category: 'suspicious' } as never, flagged: true })).toBe('suspicious');
    expect(rowVerdict({ ...plain, recommended: { action: 'uninstall', reasons: [] } as never })).toBe('notNeeded');
    expect(rowVerdict({ ...plain, flagged: true })).toBe('lookAt');
    expect(rowVerdict({ ...plain, isNew: true })).toBe('new');
    expect(rowVerdict(plain)).toBeNull();
  });

  it('gives a kept item no verdict, since its Kept badge says it', () => {
    expect(rowVerdict({ ...plain, mark: { kind: 'known', note: '' } as never, flagged: true })).toBeNull();
  });
});

describe('visibleFilters and resolveFilter', () => {
  const zero = { cleanup: 0, attention: 0, all: 9, new: 0, gone: 0, marked: 0 };

  it('shows All always, Clean up only when asked, and other chips only with something behind them', () => {
    expect(visibleFilters(zero, false)).toEqual(['all']);
    expect(visibleFilters({ ...zero, attention: 2, new: 1, marked: 3 }, true)).toEqual(['cleanup', 'attention', 'all', 'new', 'marked']);
  });

  it('keeps the picked chip while visible, else Worth a look, else All', () => {
    expect(resolveFilter('new', ['attention', 'all', 'new'])).toBe('new');
    expect(resolveFilter('new', ['attention', 'all'])).toBe('attention');
    expect(resolveFilter('gone', ['all'])).toBe('all');
  });
});

describe('undoKind', () => {
  it('names a restore point when anything is removed, the startup switch when that is all, else nothing', () => {
    expect(undoKind([])).toBeNull();
    expect(undoKind(['disable-startup', 'uninstall'])).toBe('restore');
    expect(undoKind(['remove-store-app'])).toBe('restore');
    expect(undoKind(['disable-startup'])).toBe('startup');
    expect(undoKind(['stop'])).toBeNull();
  });
});

describe('startupItems, topRecommended, giveBack', () => {
  it('lists what starts with the PC without Nexus itself or gone items', () => {
    const list = startupItems(FIXTURE_ITEMS);
    expect(list.length).toBeGreaterThan(0);
    expect(names(list)).not.toContain('Nexus');
    expect(list.every(i => i.status === 'present' && i.startupEnabled)).toBe(true);
  });

  it('puts the heaviest recommended items first, up to the limit', () => {
    const top = topRecommended(FIXTURE_ITEMS, 2);
    expect(top.length).toBeLessThanOrEqual(2);
    for (let i = 1; i < top.length; i++) expect(top[i - 1].memMb || 0).toBeGreaterThanOrEqual(top[i].memMb || 0);
    expect(topRecommended(FIXTURE_ITEMS, 0)).toEqual([]);
  });

  it('reports only what the item itself carries', () => {
    const it0 = recommendedItems(FIXTURE_ITEMS)[0];
    const g = giveBack(it0, defaultAction(it0)!);
    expect(g.memMb).toBeGreaterThanOrEqual(0);
    expect(giveBack({ ...it0, memMb: 0, diskMb: undefined }, 'stop')).toMatchObject({ memMb: 0, diskMb: 0, startup: false });
  });
});

describe('judgement', () => {
  const plain = FIXTURE_ITEMS.map(i => ({ ...i, recommended: undefined }));
  const withState = (state: 'explained' | 'pending' | 'local' | 'unavailable', reason: string | null = null) => plain.map(i => ({ ...i, explainState: state, explainReason: reason }));

  it('counts as judged whenever something is recommended, or the service predates the field', () => {
    expect(judgement(FIXTURE_ITEMS)).toBe('judged');
    expect(judgement(plain)).toBe('judged');
    expect(judgement(withState('explained'))).toBe('judged');
  });

  it('is locked when most apps were left unjudged for lack of Wingman Pro', () => {
    expect(judgement(withState('unavailable', 'not-entitled'))).toBe('locked');
    expect(judgement(withState('unavailable', 'unsendable'))).toBe('judged');
  });

  it('is looking while a real share still waits for an explanation, and ignores local classes', () => {
    expect(judgement(withState('pending', 'queued'))).toBe('looking');
    expect(judgement(withState('local', 'nexus'))).toBe('judged');
    const few = plain.map((i, n) => ({ ...i, explainState: n === 0 ? ('pending' as const) : ('explained' as const) }));
    expect(judgement(few)).toBe('judged');
  });
});

describe('hasSpeedImpact', () => {
  it('is true only when a recommended item gives back memory or a startup slot', () => {
    expect(hasSpeedImpact(FIXTURE_ITEMS)).toBe(true);
    expect(hasSpeedImpact(FIXTURE_ITEMS.map(i => ({ ...i, memMb: 0, startupEnabled: false })))).toBe(false);
    expect(hasSpeedImpact([])).toBe(false);
  });
});
