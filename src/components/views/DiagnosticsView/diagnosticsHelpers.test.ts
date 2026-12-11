// @vitest-environment node
import { Gauge } from 'lucide-react';
import { DOMAIN_ICON, domainTitleKey } from './diagnosticsHelpers';
import { describe, expect, it } from 'vitest';
import en from '../../../locales/en.json';
import {
  groupSpaceMembers,
  aggregateDomainTiles,
  coolingDetailKey,
  coolingStatusColor,
  coolingStatusLabelKey,
  driveStatusLabelKey,
  driveStatusColor,
  durationToken,
  formatBytes,
  incidentAppFaultLine,
  incidentSeverityColor,
  pnpProblemLabel,
  reasonLabel,
  reasonLabelKey,
  relativeTimeToken,
  resolveSectionState,
  statusColor,
  visibleDiagnosticsTabs,
  worstReason,
} from './diagnosticsHelpers';
import type { DiagnosticsComponent, DiagnosticsDrive, DiagnosticsIncidentApp, DiagnosticsReason } from '../../../api/diagnostics';

describe('statusColor', () => {
  it('maps every status to its token', () => {
    expect(statusColor('ok')).toBe('var(--good)');
    expect(statusColor('watch')).toBe('var(--warn)');
    expect(statusColor('act')).toBe('var(--bad)');
    expect(statusColor('unknown')).toBe('var(--text-dim)');
  });
});

describe('shared status ladder', () => {
  it('maps drive and fan states onto the three levels', () => {
    expect(driveStatusLabelKey('good')).toBe('diagnostics.status.ok');
    expect(driveStatusLabelKey('caution')).toBe('diagnostics.status.watch');
    expect(driveStatusLabelKey('warning')).toBe('diagnostics.status.watch');
    expect(driveStatusLabelKey('bad')).toBe('diagnostics.status.act');
    expect(driveStatusLabelKey('unknown')).toBe('diagnostics.status.unknown');
    expect(coolingStatusLabelKey('ok')).toBe('diagnostics.status.ok');
    expect(coolingStatusLabelKey('suspect')).toBe('diagnostics.status.watch');
    expect(coolingStatusLabelKey('blocked')).toBe('diagnostics.status.watch');
    expect(coolingStatusLabelKey('stalled')).toBe('diagnostics.status.act');
    expect(coolingDetailKey('stalled')).toBe('diagnostics.cooling.status.stalled');
    expect(coolingDetailKey('blocked')).toBe('diagnostics.cooling.status.blocked');
    expect(coolingDetailKey('ok')).toBeNull();
  });
});

describe('driveStatusColor / coolingStatusColor / incidentSeverityColor', () => {
  it('routes the worst tiers to --bad and the mid tiers to --warn', () => {
    expect(driveStatusColor('good')).toBe('var(--good)');
    expect(driveStatusColor('caution')).toBe('var(--warn)');
    expect(driveStatusColor('warning')).toBe('var(--warn)');
    expect(driveStatusColor('bad')).toBe('var(--bad)');
    expect(coolingStatusColor('stalled')).toBe('var(--bad)');
    expect(coolingStatusColor('suspect')).toBe('var(--warn)');
    expect(coolingStatusColor('blocked')).toBe('var(--warn)');
    expect(incidentSeverityColor('critical')).toBe('var(--bad)');
    expect(incidentSeverityColor('info')).toBe('var(--text-dim)');
  });
});

describe('reasonLabelKey / reasonLabel', () => {
  const reason: DiagnosticsReason = {
    code: 'smart.reallocated',
    severity: 'watch',
    summary: '5 reallocated sectors',
    detail: 'SMART attribute 05 raw value is 5.',
  };

  it('builds the key from the reason code', () => {
    expect(reasonLabelKey(reason)).toBe('diagnostics.reason.smart.reallocated');
  });

  it('uses the translated label when the key resolves', () => {
    const translate = (key: string) => (key === 'diagnostics.reason.smart.reallocated' ? 'Reallocated sectors' : key);
    expect(reasonLabel(reason, translate)).toBe('Reallocated sectors');
  });

  it('falls back to the server summary for an unmapped future code', () => {
    const unknown: DiagnosticsReason = { ...reason, code: 'future.newCode' };
    const translate = (key: string) => key; // simulates the i18n miss fallback
    expect(reasonLabel(unknown, translate)).toBe(unknown.summary);
  });
});

describe('reasonLabel for the thermal guard', () => {
  it('returns the short label, not the service summary, for the trip code', () => {
    const reason: DiagnosticsReason = {
      code: 'cooling.thermalGuardTrip',
      severity: 'act',
      summary: 'The CPU reached its limit and the thermal guard forced every fan to full speed; check the cooler.',
      detail: '',
    };
    const translate = (key: string) => (en as Record<string, string>)[key] ?? key;
    expect(reasonLabel(reason, translate)).toBe('Thermal guard tripped');
  });
});

describe('relativeTimeToken', () => {
  const now = new Date('2026-07-08T02:00:00Z').getTime();

  it('buckets under a minute as justNow', () => {
    expect(relativeTimeToken('2026-07-08T01:59:30Z', now)).toEqual({ key: 'diagnostics.time.justNow' });
  });

  it('buckets minutes', () => {
    expect(relativeTimeToken('2026-07-08T01:55:00Z', now)).toEqual({ key: 'diagnostics.time.minsAgo', n: 5 });
  });

  it('buckets hours', () => {
    expect(relativeTimeToken('2026-07-07T23:00:00Z', now)).toEqual({ key: 'diagnostics.time.hoursAgo', n: 3 });
  });

  it('buckets days', () => {
    expect(relativeTimeToken('2026-07-05T02:00:00Z', now)).toEqual({ key: 'diagnostics.time.daysAgo', n: 3 });
  });
});

describe('durationToken', () => {
  it('buckets under a minute as seconds', () => {
    expect(durationToken(45_000_000)).toEqual({ key: 'diagnostics.duration.seconds', params: { s: '45' } });
  });

  it('buckets under an hour as minutes', () => {
    // 1,658,139,360us ~= 27.6min - the GPU throttle example from the contract.
    expect(durationToken(1_658_139_360)).toEqual({ key: 'diagnostics.duration.minutes', params: { m: '27' } });
  });

  it('buckets an hour or more as hours+minutes', () => {
    expect(durationToken(90 * 60 * 1_000_000)).toEqual({ key: 'diagnostics.duration.hoursMinutes', params: { h: '1', m: '30' } });
  });
});

describe('resolveSectionState', () => {
  it('shows loading before the first successful fetch', () => {
    expect(resolveSectionState({ hasData: false, loading: true, error: false, supported: true, isEmpty: false })).toBe('loading');
  });

  it('shows error only once a fetch has actually failed with no data', () => {
    expect(resolveSectionState({ hasData: false, loading: false, error: true, supported: true, isEmpty: false })).toBe('error');
  });

  it('shows notSupported once data has arrived but the platform lacks it', () => {
    expect(resolveSectionState({ hasData: true, loading: false, error: false, supported: false, isEmpty: false })).toBe('notSupported');
  });

  it('shows empty when supported but no items were found', () => {
    expect(resolveSectionState({ hasData: true, loading: false, error: false, supported: true, isEmpty: true })).toBe('empty');
  });

  it('shows content when data is present, supported, and non-empty', () => {
    expect(resolveSectionState({ hasData: true, loading: false, error: false, supported: true, isEmpty: false })).toBe('content');
  });
});

describe('worstReason', () => {
  const components: DiagnosticsComponent[] = [
    { id: 'storage:a', kind: 'storage', name: 'A', status: 'ok', reasons: [] },
    {
      id: 'storage:b', kind: 'storage', name: 'B', status: 'watch',
      reasons: [{ code: 'smart.reallocated', severity: 'watch', summary: 'watch reason', detail: '' }],
    },
    {
      id: 'cooling:pump', kind: 'cooling', name: 'Pump', status: 'act',
      reasons: [{ code: 'cooling.pumpStall', severity: 'act', summary: 'act reason', detail: '' }],
    },
  ];

  it('picks the highest-severity reason across all components', () => {
    expect(worstReason(components)?.code).toBe('cooling.pumpStall');
  });

  it('returns null when nothing is flagged', () => {
    expect(worstReason([{ id: 'x', kind: 'system', name: 'X', status: 'ok', reasons: [] }])).toBeNull();
  });
});

describe('formatBytes', () => {
  it('scales through the ladder', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2000398934016)).toBe('1.8 TB');
    expect(formatBytes(17179869184)).toBe('16 GB');
  });
});

describe('aggregateDomainTiles', () => {
  const comp = (kind: DiagnosticsComponent['kind'], status: DiagnosticsComponent['status'], reasons: DiagnosticsReason[] = []): DiagnosticsComponent =>
    ({ id: `${kind}:x`, kind, name: kind, status, reasons });

  it('always returns the four domains in cooling/storage/memory/system order', () => {
    expect(aggregateDomainTiles([]).map(t => t.domain)).toEqual(['cooling', 'storage', 'memory', 'system']);
  });

  it('marks a domain with no component as unknown, an unflagged domain as ok', () => {
    const tiles = aggregateDomainTiles([comp('memory', 'ok')]);
    expect(tiles.find(t => t.domain === 'storage')?.status).toBe('unknown');
    expect(tiles.find(t => t.domain === 'memory')?.status).toBe('ok');
  });

  it('folds GPU into the Cooling tile, taking the worst status and concatenating reasons', () => {
    const gpuReason: DiagnosticsReason = { code: 'gpu.thermalThrottle', severity: 'watch', summary: 'throttling', detail: 'd' };
    const tiles = aggregateDomainTiles([
      comp('cooling', 'ok'),
      { id: 'gpu:0', kind: 'gpu', name: 'GPU', status: 'watch', reasons: [gpuReason] },
    ]);
    const cooling = tiles.find(t => t.domain === 'cooling');
    expect(cooling?.status).toBe('watch');
    expect(cooling?.reasons).toContain(gpuReason);
  });

  it('grades the Cooling tile by active Watchlist alerts and carries their reasons', () => {
    const alertReason: DiagnosticsReason = { code: 'alerts.sensorThreshold', severity: 'act', summary: 'CPU above 40', detail: 'd' };
    const tiles = aggregateDomainTiles([
      comp('cooling', 'ok'),
      { id: 'alert:1', kind: 'alerts', name: 'CPU', status: 'act', reasons: [alertReason] },
      { id: 'alert:2', kind: 'alerts', name: 'GPU', status: 'watch', reasons: [] },
    ]);
    const cooling = tiles.find(t => t.domain === 'cooling');
    expect(cooling?.status).toBe('act');
    expect(cooling?.reasons).toEqual([alertReason]);
    expect(aggregateDomainTiles([comp('cooling', 'ok'), { id: 'alert:1', kind: 'alerts', name: 'CPU', status: 'act', reasons: [alertReason] }], { alertReasons: false }).find(t => t.domain === 'cooling')?.reasons).toEqual([]);
    expect(aggregateDomainTiles([comp('cooling', 'ok'), comp('alerts', 'watch')]).find(t => t.domain === 'cooling')?.status).toBe('watch');
  });

  it('takes the worst status across multiple same-domain components', () => {
    const tiles = aggregateDomainTiles([comp('storage', 'ok'), comp('storage', 'act')]);
    expect(tiles.find(t => t.domain === 'storage')?.status).toBe('act');
  });

  it('an unmeasured member does not outrank a healthy sibling, but keeps its reason', () => {
    // A GPU no NVML can read folds into Cooling as 'unknown'; the tile must
    // still read the cooling devices' own healthy result.
    const gap: DiagnosticsReason = { code: 'gpu.noHealthSource', severity: 'unknown', summary: 'no telemetry', detail: 'd' };
    const tiles = aggregateDomainTiles([
      comp('cooling', 'ok'),
      { id: 'gpu:0', kind: 'gpu', name: 'AMD Radeon RX 6800', status: 'unknown', reasons: [gap] },
    ]);
    const cooling = tiles.find(t => t.domain === 'cooling');
    expect(cooling?.status).toBe('ok');
    expect(cooling?.reasons).toContain(gap);
  });

  it('stays unknown when every member of the domain is unmeasured', () => {
    const tiles = aggregateDomainTiles([{ id: 'gpu:0', kind: 'gpu', name: 'GPU', status: 'unknown', reasons: [] }]);
    expect(tiles.find(t => t.domain === 'cooling')?.status).toBe('unknown');
  });

  it('orders concatenated reasons worst first', () => {
    const gap: DiagnosticsReason = { code: 'gpu.noHealthSource', severity: 'unknown', summary: 'no telemetry', detail: 'd' };
    const stall: DiagnosticsReason = { code: 'cooling.fanStall', severity: 'act', summary: 'stalled', detail: 'd' };
    const tiles = aggregateDomainTiles([
      { id: 'gpu:0', kind: 'gpu', name: 'GPU', status: 'unknown', reasons: [gap] },
      { id: 'cooling:1', kind: 'cooling', name: 'Fan', status: 'act', reasons: [stall] },
    ]);
    const cooling = tiles.find(t => t.domain === 'cooling');
    expect(cooling?.status).toBe('act');
    expect(cooling?.reasons).toEqual([stall, gap]);
  });
});

describe('pnpProblemLabel', () => {
  it('resolves a mapped code to its translation key', () => {
    const translate = (key: string) => (key === 'diagnostics.system.problemCode.28' ? 'Drivers for this device are not installed.' : key);
    expect(pnpProblemLabel(28, translate)).toBe('Drivers for this device are not installed.');
  });

  it('falls back to a generic labeled line for an unmapped code', () => {
    const translate = (key: string, params?: Record<string, string>) =>
      key === 'diagnostics.system.problemCodeFallback' ? `Device Manager problem code ${params?.code}` : key;
    expect(pnpProblemLabel(99, translate)).toBe('Device Manager problem code 99');
  });
});

describe('incidentAppFaultLine', () => {
  const app = (overrides: Partial<DiagnosticsIncidentApp>): DiagnosticsIncidentApp => ({
    name: 'app.exe', path: 'C:/app.exe', exceptionCode: '', faultingModule: '', isGame: false, ...overrides,
  });

  it('joins module and code when both are present', () => {
    expect(incidentAppFaultLine(app({ faultingModule: 'ntdll.dll', exceptionCode: 'c0000005' }))).toBe('ntdll.dll (c0000005)');
  });

  it('drops the empty parens when only the module is known', () => {
    expect(incidentAppFaultLine(app({ faultingModule: 'ntdll.dll', exceptionCode: '' }))).toBe('ntdll.dll');
  });

  it('drops the leading space when only the code is known', () => {
    expect(incidentAppFaultLine(app({ faultingModule: '', exceptionCode: 'c0000005' }))).toBe('c0000005');
  });

  it('returns null when neither is known', () => {
    expect(incidentAppFaultLine(app({ faultingModule: '', exceptionCode: '' }))).toBeNull();
  });
});

describe('visibleDiagnosticsTabs', () => {
  const allTabs = ['summary', 'cooling', 'storage', 'memory', 'system'];

  it('shows every tab on windows', () => {
    expect(visibleDiagnosticsTabs('windows')).toEqual(allTabs);
  });

  it('shows every tab when the platform is unknown', () => {
    expect(visibleDiagnosticsTabs('')).toEqual(allTabs);
  });

  it('hides Memory on linux (no Linux equivalent of Windows Memory Diagnostic)', () => {
    expect(visibleDiagnosticsTabs('linux')).toEqual(['summary', 'cooling', 'storage', 'system']);
  });

  it('keeps only Summary/Sensors/Cooling on macos (no SMART/PnP/event-log diagnostics)', () => {
    expect(visibleDiagnosticsTabs('macos')).toEqual(['summary', 'cooling']);
  });
});

describe('cooling domain tile', () => {
  it('is titled and iconed like the Sensors tab', () => {
    expect(domainTitleKey('cooling')).toBe('diagnostics.tab.thermals');
    expect(domainTitleKey('storage')).toBe('diagnostics.kind.storage');
    expect(DOMAIN_ICON.cooling).toBe(Gauge);
  });
});

describe('groupSpaceMembers', () => {
  const drive = (id: string, memberOf?: string): DiagnosticsDrive => ({
    id, name: id, serial: '', bus: 'nvme', sizeBytes: null, temperatureC: null, powerOnHours: null, powerCycles: null,
    healthPercent: null, status: 'unknown', statusReasons: [], attributes: [], nvme: null, ...(memberOf ? { memberOf } : {}),
  });

  it('lists pool members under their space and keeps drive order', () => {
    const groups = groupSpaceMembers([drive('os'), drive('m1', 'space'), drive('space'), drive('m2', 'space')]);
    expect(groups.map(g => [g.drive.id, g.members.map(m => m.id)])).toEqual([['os', []], ['space', ['m1', 'm2']]]);
  });

  it('keeps a member whose space is not listed as its own entry', () => {
    const groups = groupSpaceMembers([drive('m1', 'gone')]);
    expect(groups.map(g => g.drive.id)).toEqual(['m1']);
  });

  it('never drops drives that point at each other', () => {
    const groups = groupSpaceMembers([drive('a', 'b'), drive('b', 'a')]);
    expect(groups.map(g => g.drive.id)).toEqual(['a', 'b']);
  });
});
