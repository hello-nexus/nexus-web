import type { ScanFindings } from '../../../api/wingmanScan';
import type { UpdateStatus } from '../../../api/update';
import type { HomeInputs } from './homeInsights';
import type { HomeTarget } from './homeTargets';
import { defaultAction, judgement, recommendedItems, startupItems } from './scan/scanUtils';

export type CheckupId = 'apps' | 'startup' | 'temps' | 'stability' | 'drives' | 'update';
/** `info` is a line that makes no judgement yet: not checked, still looking, or needs Wingman Pro. */
export type CheckupState = 'good' | 'warn' | 'info';

export interface CheckupRow {
  id: CheckupId;
  state: CheckupState;
  /** Base translation key of the sentence; a row with a `count` takes the plural suffix. */
  detailKey: string;
  count?: number;
  params?: Record<string, number>;
  /** Where a click goes: the Scan tab or a place elsewhere in the app. Null for a row that is only information. */
  target: 'scan' | HomeTarget | null;
}

const KEY = 'wingman.home.checkup.';

function appsRow(findings: ScanFindings | null, scanRunning: boolean): CheckupRow | null {
  if (!findings || !findings.supported) return null;
  if (scanRunning) return { id: 'apps', state: 'info', detailKey: 'wingman.hero.checking.title', target: null };
  if (findings.lastScanUtcMs === 0) return { id: 'apps', state: 'info', detailKey: 'wingman.hero.never.sub', target: null };
  const todo = recommendedItems(findings.items).length;
  if (todo > 0) return { id: 'apps', state: 'warn', detailKey: `${KEY}apps.warn`, count: todo, target: 'scan' };
  // An empty list vouches for nothing until the apps were actually weighed.
  const weighed = judgement(findings.items);
  if (weighed === 'locked') return { id: 'apps', state: 'info', detailKey: 'wingman.hero.locked.title', target: null };
  if (weighed === 'looking') return { id: 'apps', state: 'info', detailKey: 'wingman.hero.looking.title', target: 'scan' };
  const checked = findings.items.filter(i => i.status === 'present').length;
  return { id: 'apps', state: 'good', detailKey: `${KEY}apps.good`, count: checked, target: 'scan' };
}

function startupRow(findings: ScanFindings | null): CheckupRow | null {
  if (!findings || !findings.supported || findings.lastScanUtcMs === 0) return null;
  const starting = startupItems(findings.items).length;
  if (starting === 0) return null;
  if (judgement(findings.items) !== 'judged') return null;
  const off = recommendedItems(findings.items).filter(i => defaultAction(i) === 'disable-startup' && i.startupEnabled).length;
  return off > 0
    ? { id: 'startup', state: 'warn', detailKey: `${KEY}startup.warn`, count: starting, params: { off }, target: 'scan' }
    : { id: 'startup', state: 'good', detailKey: `${KEY}startup.good`, count: starting, target: 'scan' };
}

function tempsRow(temps: HomeInputs['temps']): CheckupRow | null {
  if (!temps || !temps.supported || !temps.series.some(s => s.points.length > 0)) return null;
  const hot = temps.episodeTotal ?? temps.episodes.length;
  const target: HomeTarget = { place: 'diagnostics', with: { sub: 'cooling', range: '7d' } };
  return hot > 0
    ? { id: 'temps', state: 'warn', detailKey: `${KEY}temps.warn`, count: hot, target }
    : { id: 'temps', state: 'good', detailKey: `${KEY}temps.good`, target };
}

function stabilityRow(system: HomeInputs['system']): CheckupRow | null {
  if (!system || !system.supported || !system.counts30d) return null;
  const c = system.counts30d;
  // Only whole-PC crashes count: app crashes are routine, and the hardware-error count cannot tell corrected errors from real ones.
  const n = c.bugchecks + c.dirtyShutdowns;
  if (!Number.isFinite(n)) return null;
  const target: HomeTarget = { place: 'diagnostics', with: { sub: 'system', range: '30d' } };
  return n > 0
    ? { id: 'stability', state: 'warn', detailKey: `${KEY}stability.warn`, count: n, target }
    : { id: 'stability', state: 'good', detailKey: `${KEY}stability.good`, target };
}

function drivesRow(smart: HomeInputs['smart']): CheckupRow | null {
  if (!smart || !smart.supported || !smart.drives.some(d => d.status !== 'unknown')) return null;
  const worried = smart.drives.filter(d => d.status === 'caution' || d.status === 'warning' || d.status === 'bad').length;
  const target: HomeTarget = { place: 'diagnostics', with: { sub: 'storage' } };
  return worried > 0
    ? { id: 'drives', state: 'warn', detailKey: `${KEY}drives.warn`, count: worried, target }
    : { id: 'drives', state: 'good', detailKey: `${KEY}drives.good`, target };
}

function updateRow(update: UpdateStatus | null): CheckupRow | null {
  if (!update || update.lastCheckedUnix <= 0 || update.lastCheckError) return null;
  return update.updateAvailable
    ? { id: 'update', state: 'warn', detailKey: `${KEY}update.warn`, target: { place: 'settings', with: { section: 'general' } } }
    : { id: 'update', state: 'good', detailKey: `${KEY}update.good`, target: null };
}

/** Plain status lines for what Wingman can vouch for: each from data the page read, and left out when that data is missing. Worth-a-look rows lead. */
export function buildCheckup(findings: ScanFindings | null, inputs: Pick<HomeInputs, 'temps' | 'system' | 'smart' | 'update'>, scanRunning = false): CheckupRow[] {
  const rows = [appsRow(findings, scanRunning), startupRow(findings), tempsRow(inputs.temps), stabilityRow(inputs.system), drivesRow(inputs.smart), updateRow(inputs.update)]
    .filter((r): r is CheckupRow => r !== null);
  const rank = (r: CheckupRow) => (r.state === 'warn' ? 0 : r.id === 'apps' ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b));
}

/** Rows outside the scan that the hero counts as worth a look; an available update is not a worry about the PC. */
export const watchCount = (rows: readonly CheckupRow[]): number =>
  rows.filter(r => r.state === 'warn' && (r.id === 'temps' || r.id === 'stability' || r.id === 'drives')).length;

/** A row outside the scan reads good, so "in good shape" rests on the PC itself; an up-to-date app is not evidence of that. */
export const hasGoodSign = (rows: readonly CheckupRow[]): boolean =>
  rows.some(r => r.state === 'good' && (r.id === 'temps' || r.id === 'stability' || r.id === 'drives'));
