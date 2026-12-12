import type { ScanAi, ScanFindings, ScanItem } from '../../../../api/wingmanScan';

export const SCAN_NOW = Date.UTC(2026, 11, 12, 12, 0, 0);
const DAY = 86_400_000;
const FIRST_SCAN = SCAN_NOW - 30 * DAY;
const MONTH = 30 * DAY;

const ai = (what: string, category: ScanAi['category'], gamingImpact: ScanAi['gamingImpact'], safeToRemove: ScanAi['safeToRemove'], note: string): ScanAi =>
  ({ what, category, gamingImpact, safeToRemove, note, explainedUtcMs: FIRST_SCAN });

const base = (over: Partial<ScanItem> & Pick<ScanItem, 'key' | 'name'>): ScanItem => ({
  publisher: '',
  kinds: ['app'],
  sources: [],
  signer: '',
  signed: true,
  runsAsSystem: false,
  orphan: false,
  missingFile: false,
  memMb: 0,
  cpuPct7d: 0,
  startupEnabled: false,
  canUninstall: false,
  canRemoveStoreApp: false,
  canDisableStartup: false,
  canStop: false,
  usedDays30: 0,
  nexusReplaces: false,
  neededByGames: false,
  isNew: false,
  firstSeenUtcMs: FIRST_SCAN,
  lastSeenUtcMs: SCAN_NOW,
  status: 'present',
  flagged: false,
  ...over,
});

/** A mid-size PC: shapes follow a real lab scan, with names and numbers trimmed. */
export const FIXTURE_ITEMS: ScanItem[] = [
  base({
    key: 'hikvision|hikcentral lite', name: 'HikCentral Lite', publisher: 'Hikvision', kinds: ['app', 'service'],
    sources: [{ kind: 'service', detail: 'HikCentralServer' }], memMb: 917, cpuPct7d: 3.4, inGameCpuPct: 2.1, inGameMemMb: 880,
    startupEnabled: true, runsAsSystem: true, flagged: true,
    diskMb: 14_336, canUninstall: true, canDisableStartup: true, canStop: true,
    lastUsedUtcMs: SCAN_NOW - 4 * MONTH, usedDays30: 0,
    hardwareLink: { vendor: 'Hikvision', present: false, lastSeenUtcMs: Date.UTC(2026, 2, 10) },
    recommended: { action: 'uninstall', reasons: ['category-bloat', 'unused-60d', 'hardware-absent'] },
    ai: ai('Hikvision camera and video management server suite', 'bloat', 'high', 'maybe', 'Remove if you have no cameras.'),
  }),
  base({
    key: 'microsoft|softlanding refresh task', name: 'SoftLandingRefreshForExpirationTask', publisher: 'Microsoft', kinds: ['task'],
    sources: [{ kind: 'task', detail: 'Microsoft\\Windows\\SoftLanding' }], startupEnabled: true, flagged: true,
    canUninstall: false, canRemoveStoreApp: false, canDisableStartup: true,
    recommended: { action: 'disable-startup', reasons: ['category-bloat'] },
    ai: ai('Windows tips and promotion refresh task', 'bloat', 'none', 'yes', 'Part of the Windows suggestions feature.'),
  }),
  base({
    key: 'unknown|rtkauduservice', name: 'RtkAudUService', kinds: ['startup'], sources: [{ kind: 'startup', detail: 'Run key' }],
    signed: false, orphan: true, startupEnabled: true, flagged: true, canDisableStartup: true,
  }),
  base({
    key: 'nzxt|nzxt cam', name: 'NZXT CAM', publisher: 'NZXT', kinds: ['app', 'service'], sources: [{ kind: 'service', detail: 'CAMService' }],
    memMb: 5, cpuPct7d: 0.1, startupEnabled: true,
    nexusReplaces: true, hardwareLink: { vendor: 'NZXT', present: true }, canUninstall: true, canStop: true,
    recommended: { action: 'stop', reasons: ['nexus-replaces'] },
    ai: ai('NZXT hardware monitoring and cooler control software', 'driver-hardware', 'low', 'maybe', 'Needed only if you own NZXT hardware.'),
  }),
  base({
    key: 'purslane tech|rustdesk', name: 'RustDesk', publisher: 'Purslane Tech', kinds: ['app', 'service', 'startup'],
    sources: [{ kind: 'startup', detail: 'RustDesk Tray' }], memMb: 246, cpuPct7d: 0.4, startupEnabled: true,
    canUninstall: true, canDisableStartup: true,
    ai: ai('Remote desktop access tool', 'optional', 'low', 'maybe', 'Keep it only if you use remote access.'),
  }),
  base({
    key: 'microsoft|clipchamp', name: 'Clipchamp', publisher: 'Microsoft', kinds: ['store-app'], canRemoveStoreApp: true,
    ai: ai('Microsoft video editor', 'bloat', 'none', 'yes', 'Store app.'),
    mark: { mark: 'known', note: 'Used for clips', markedUtcMs: SCAN_NOW - 2 * DAY },
  }),
  base({
    key: 'microsoft|phone link', name: 'Phone Link', publisher: 'Microsoft', kinds: ['store-app'], memMb: 155, canRemoveStoreApp: true,
    firstSeenUtcMs: SCAN_NOW - 2 * DAY, isNew: true,
    ai: ai('Windows phone integration app', 'optional', 'low', 'yes', 'Remove if unused.'),
  }),
  base({
    key: 'razer|razer game manager service 3', name: 'Razer Game Manager Service 3', publisher: 'Razer', kinds: ['app', 'service'],
    memMb: 235, neededByGames: true, canUninstall: true, canDisableStartup: true,
  }),
  base({
    key: 'nexus|nexus', name: 'Nexus', publisher: 'Nexus', kinds: ['app', 'service'], memMb: 210, localClass: 'nexus', startupEnabled: true,
  }),
  base({
    key: 'proton ag|proton vpn', name: 'Proton VPN', publisher: 'Proton AG', status: 'gone', memMb: 381, lastSeenUtcMs: SCAN_NOW - 5 * DAY,
    ai: ai('VPN client', 'useful', 'none', 'maybe', 'Needed only if you use the VPN.'),
  }),
];

export const FIXTURE_FINDINGS: ScanFindings = {
  lastScanUtcMs: SCAN_NOW - 3_600_000,
  supported: true,
  firstScan: { completedUtcMs: FIRST_SCAN, reviewed: true },
  reclaimed: { memMb: 0, diskMb: 0, startupItems: 0, sinceUtcMs: 0 },
  items: FIXTURE_ITEMS,
  changes: [
    { tUtcMs: SCAN_NOW - 2 * DAY, key: 'microsoft|phone link', name: 'Phone Link', type: 'appeared' },
    { tUtcMs: SCAN_NOW - 2 * DAY, key: 'microsoft|clipchamp', name: 'Clipchamp', type: 'marked', detail: 'known' },
    { tUtcMs: SCAN_NOW - 5 * DAY, key: 'proton ag|proton vpn', name: 'Proton VPN', type: 'gone' },
    { tUtcMs: SCAN_NOW - 6 * DAY, key: 'proton ag|proton vpn', name: 'Proton VPN', type: 'uninstalled' },
    { tUtcMs: SCAN_NOW - 9 * DAY, key: 'purslane tech|rustdesk', name: 'RustDesk', type: 'startup-disabled' },
  ],
};
