import { describe, expect, it } from 'vitest';
import type { ScanFindings } from '../../../../api/wingmanScan';
import { FIXTURE_FINDINGS, FIXTURE_ITEMS, SCAN_NOW } from './scanFixtures';
import {
  canToggleStartup, canUninstall, changesFor, cleanedUpItems, filterItems, flagReasons, formatMemory, isNewItem,
  scanCounts, scanHomeFacts, scanPanelState, sortItems, unreviewedFlaggedCount,
  availableActions, cleanupCandidates, cleanupTotals, defaultAction, firstScanPending, groupCandidates, isPreselected,
} from './scanUtils';

const names = (items: { name: string }[]) => items.map(i => i.name);
const item = (name: string) => FIXTURE_ITEMS.find(i => i.name === name)!;

describe('filterItems', () => {
  it('Needs attention lists the flagged, present items only', () => {
    expect(names(filterItems(FIXTURE_ITEMS, 'attention', SCAN_NOW)).sort()).toEqual(['HikCentral Lite', 'RtkAudUService', 'SoftLandingRefreshForExpirationTask']);
  });

  it('All excludes items that are gone', () => {
    const all = filterItems(FIXTURE_ITEMS, 'all', SCAN_NOW);
    expect(all).toHaveLength(FIXTURE_ITEMS.length - 1);
    expect(names(all)).not.toContain('Proton VPN');
  });

  it('Bloat and Suspicious follow the explanation category, and a marked bloat item still shows under Bloat', () => {
    expect(names(filterItems(FIXTURE_ITEMS, 'bloat', SCAN_NOW)).sort()).toEqual(['Clipchamp', 'HikCentral Lite', 'SoftLandingRefreshForExpirationTask']);
    expect(filterItems(FIXTURE_ITEMS, 'suspicious', SCAN_NOW)).toEqual([]);
  });

  it('New is an item first seen after the first scan, within a week, and never the first scan itself', () => {
    expect(names(filterItems(FIXTURE_ITEMS, 'new', SCAN_NOW))).toEqual(['Phone Link']);
    expect(filterItems(FIXTURE_ITEMS, 'new', SCAN_NOW + 30 * 86_400_000)).toEqual([]);
  });

  it('Gone and Marked pick by status and by mark', () => {
    expect(names(filterItems(FIXTURE_ITEMS, 'gone', SCAN_NOW))).toEqual(['Proton VPN']);
    expect(names(filterItems(FIXTURE_ITEMS, 'marked', SCAN_NOW))).toEqual(['Clipchamp']);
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
    expect(scanCounts(FIXTURE_FINDINGS, SCAN_NOW)).toEqual({ explained: 6 + 1, flagged: 3, fresh: 1, gone: 1, marked: 1 });
  });

  it('counts a Nexus-owned item as explained without an AI result', () => {
    expect(scanCounts({ ...FIXTURE_FINDINGS, items: [item('Nexus')] }, SCAN_NOW).explained).toBe(1);
  });
});

describe('sortItems', () => {
  it('puts flagged first, then the heaviest memory, then the name', () => {
    expect(names(sortItems(filterItems(FIXTURE_ITEMS, 'all', SCAN_NOW))).slice(0, 4)).toEqual(['HikCentral Lite', 'RtkAudUService', 'SoftLandingRefreshForExpirationTask', 'RustDesk']);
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

  it('sums the last measured memory of the cleaned-up items, and reports none when nothing was measured', () => {
    expect(scanHomeFacts(FIXTURE_FINDINGS, SCAN_NOW)).toEqual({ explained: 7, flagged: 3, cleaned: 1, freedMb: 381, reclaimedMemMb: null, reclaimedDiskMb: null, firstScanPending: false });
    const unmeasured = { ...FIXTURE_FINDINGS, items: FIXTURE_ITEMS.map(i => ({ ...i, memMb: 0 })) };
    expect(scanHomeFacts(unmeasured, SCAN_NOW).freedMb).toBeNull();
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

describe('isNewItem', () => {
  it('treats items within an hour of the earliest as the first scan', () => {
    expect(isNewItem({ ...item('Phone Link'), firstSeenUtcMs: 1_000 + 1_800_000 }, 1_000, 1_000 + 1_800_000)).toBe(false);
  });
});

describe('formatMemory', () => {
  it('uses MB below a gigabyte and one-decimal GB above', () => {
    expect(formatMemory(498, 'en-US')).toBe('498 MB');
    expect(formatMemory(1229, 'en-US')).toBe('1.2 GB');
  });
});

describe('unreviewedFlaggedCount', () => {
  const flaggedNew = { ...item('Phone Link'), flagged: true };
  const withItems = (...extra: typeof FIXTURE_ITEMS) => ({ ...FIXTURE_FINDINGS, items: [...FIXTURE_ITEMS, ...extra] });

  it('counts flagged items that appeared after the first scan, and not flagged items from the first scan', () => {
    expect(unreviewedFlaggedCount(FIXTURE_FINDINGS, SCAN_NOW)).toBe(0);
    expect(unreviewedFlaggedCount(withItems({ ...flaggedNew, key: 'a' }, { ...flaggedNew, key: 'b' }, { ...flaggedNew, key: 'c' }), SCAN_NOW)).toBe(3);
  });

  it('skips a new item that is not flagged, one that is gone, and one marked and so no longer flagged', () => {
    expect(unreviewedFlaggedCount(withItems({ ...flaggedNew, key: 'a', flagged: false }, { ...flaggedNew, key: 'b', status: 'gone' }), SCAN_NOW)).toBe(0);
  });

  it('is 0 on an unsupported system', () => {
    expect(unreviewedFlaggedCount({ ...withItems({ ...flaggedNew, key: 'a' }), supported: false }, SCAN_NOW)).toBe(0);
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

  it('falls back to reading the kinds when an older service sends no can flags', () => {
    expect(availableActions(item('Clipchamp'))).toEqual(['remove-store-app']);
    expect(availableActions(item('RustDesk'))).toEqual(['uninstall', 'disable-startup']);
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
    const facts = scanHomeFacts({ ...FIXTURE_FINDINGS, reclaimed: { memMb: 1200, diskMb: 0, startupItems: 2, since: 1 } }, SCAN_NOW);
    expect(facts.reclaimedMemMb).toBe(1200);
    expect(facts.reclaimedDiskMb).toBeNull();
  });
});
