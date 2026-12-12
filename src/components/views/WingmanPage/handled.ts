import type { HomeFormat } from './homeInsights';
import { shortenName } from './homeSummary';
import type { HomeTarget } from './homeTargets';
import { isAutoEventKind } from '../../../api/monitoringEvents';

const DAY_MS = 86_400_000;
export const HANDLED_RANGES = [7, 30] as const;
export type HandledRange = (typeof HANDLED_RANGES)[number];
export const HANDLED_FEED_COUNT = 8;
/** Held time under this reads as noise, so the focus tile counts occurrences instead. */
const MIN_FOCUS_HELD_SEC = 60;

/** The slice of a stored monitoring event the Home tab reads. */
export interface HandledEvent {
  id: number;
  t: number;
  kind: string;
  detail: string | null;
}

/** Everything Nexus did on its own: the `auto.` kinds plus the thermal guard's trips. */
export const isHandledKind = (kind: string): boolean => isAutoEventKind(kind) || kind === 'thermalGuard';

export type HandledTileId =
  | 'lighting' | 'idleDim' | 'conflicts' | 'dynamicLighting' | 'rgb' | 'devices' | 'fans'
  | 'guard' | 'focus' | 'setup' | 'updates' | 'alerts';

interface TileDef { id: HandledTileId; kinds: readonly string[]; target: HomeTarget }

// Order is the tie-break when two tiles have the same count.
const TILE_DEFS: readonly TileDef[] = [
  { id: 'lighting', kinds: ['auto.lighting-restored', 'auto.lights-off'], target: { place: 'lighting' } },
  { id: 'guard', kinds: ['thermalGuard'], target: { place: 'cooling' } },
  { id: 'conflicts', kinds: ['auto.conflict-ended'], target: { place: 'settings', with: { section: 'general' } } },
  { id: 'devices', kinds: ['auto.device-reconnected'], target: { place: 'devices' } },
  { id: 'fans', kinds: ['auto.fan-retaken', 'auto.gpu-fan-handoff', 'auto.fans-watchdog', 'auto.fan-curve-healed'], target: { place: 'cooling' } },
  { id: 'rgb', kinds: ['auto.rgb-recovered', 'auto.rgb-redetected', 'auto.rgb-reclaimed'], target: { place: 'devices' } },
  { id: 'idleDim', kinds: ['auto.idle-dim'], target: { place: 'lighting' } },
  { id: 'dynamicLighting', kinds: ['auto.dynamic-lighting-off'], target: { place: 'lighting' } },
  { id: 'focus', kinds: ['auto.focus-on', 'auto.focus-off'], target: { place: 'monitoring', with: { range: '7d' } } },
  { id: 'setup', kinds: ['auto.setup-restored', 'auto.settings-rescued', 'auto.profile-switched'], target: { place: 'profiles' } },
  { id: 'updates', kinds: ['auto.updated'], target: { place: 'settings', with: { section: 'general' } } },
  { id: 'alerts', kinds: ['auto.alert'], target: { place: 'diagnostics', with: { sub: 'summary' } } },
];

export interface HandledTile {
  id: HandledTileId;
  /** What the tile counts: events, or sessions for focus mode. The hero is the sum of these. */
  count: number;
  /** The big text: a count, or the time notifications were held. */
  value: string;
  /** Translation key; a plural tile takes the `.one` / `.other` suffix for `count`. */
  labelKey: string;
  plural: boolean;
  /** Names shortened for display. */
  labelParams: Record<string, string>;
  /** The same params untouched, for the tooltip and the accessible name. */
  fullParams: Record<string, string>;
  target: HomeTarget;
}

/** Handled events inside the window, newest first. */
export function handledInRange(events: readonly HandledEvent[], nowMs: number, days: number): HandledEvent[] {
  const from = nowMs - days * DAY_MS;
  return events.filter(e => isHandledKind(e.kind) && e.t >= from && e.t <= nowMs).sort((a, b) => b.t - a.t);
}

/** A temperature in a guard trip's detail, when the service wrote one (for example `96` or `96.5 C`). */
export function guardPeakC(detail: string | null): number | null {
  const m = detail ? /\d{2,3}(?:\.\d+)?/.exec(detail) : null;
  const c = m ? Number(m[0]) : NaN;
  return Number.isFinite(c) && c > 0 && c < 200 ? c : null;
}

const secondsOf = (detail: string | null): number => {
  const n = detail && /^\d+(?:\.\d+)?$/.test(detail.trim()) ? Number(detail) : 0;
  return Number.isFinite(n) ? n : 0;
};

const CATEGORY: Readonly<Record<string, HandledTileId>> = Object.fromEntries(TILE_DEFS.flatMap(d => d.kinds.map(k => [k, d.id])));

const keyOf = (id: HandledTileId, variant?: string) => `wingman.home.handled.tile.${id}${variant ? `.${variant}` : ''}`;

/** Focus mode: one session per on event plus one per off event with no on before it (its start came before the window or was never recorded); held seconds are clipped to the window. */
function focusFigures(events: readonly HandledEvent[], fromMs: number): { sessions: number; heldSec: number } {
  let sessions = 0;
  let heldSec = 0;
  let open = 0;
  for (const e of [...events].sort((x, y) => x.t - y.t)) {
    if (e.kind === 'auto.focus-on') { sessions++; open++; continue; }
    if (e.kind !== 'auto.focus-off') continue;
    if (open > 0) open--; else sessions++;
    heldSec += Math.min(secondsOf(e.detail), Math.max(0, (e.t - fromMs) / 1000));
  }
  return { sessions, heldSec };
}

/** One tile per category with a nonzero count, biggest first. `events` are the window's handled events. */
export function buildHandledTiles(events: readonly HandledEvent[], fmt: HomeFormat, fromMs = 0): HandledTile[] {
  const tiles: HandledTile[] = [];
  for (const def of TILE_DEFS) {
    const mine = events.filter(e => def.kinds.includes(e.kind));
    if (mine.length === 0) continue;
    const base = { id: def.id, count: mine.length, value: fmt.whole(mine.length), target: def.target, plural: true, labelParams: {}, fullParams: {} };
    if (def.id === 'conflicts') {
      const apps = [...new Set(mine.map(e => e.detail?.trim() ?? '').filter(a => a !== ''))];
      tiles.push(apps.length === 1
        ? { ...base, labelKey: keyOf('conflicts', 'named'), labelParams: { app: shortenName(apps[0]) }, fullParams: { app: apps[0] } }
        : { ...base, labelKey: keyOf('conflicts') });
    } else if (def.id === 'focus') {
      const { sessions, heldSec } = focusFigures(mine, fromMs);
      if (sessions === 0) continue;
      tiles.push(heldSec >= MIN_FOCUS_HELD_SEC
        ? { ...base, count: sessions, value: fmt.duration(heldSec * 1000), labelKey: keyOf('focus', 'held'), plural: false }
        : { ...base, count: sessions, value: fmt.whole(sessions), labelKey: keyOf('focus', 'on') });
    } else {
      tiles.push({ ...base, labelKey: keyOf(def.id) });
    }
  }
  // Array.prototype.sort is stable, so equal counts keep the definition order.
  return tiles.sort((a, b) => b.count - a.count);
}

/** The hero number: exactly the sum of the tiles shown. */
export const handledTotal = (tiles: readonly HandledTile[]): number => tiles.reduce((sum, t) => sum + t.count, 0);

export interface HandledFeedItem {
  id: number;
  category: HandledTileId;
  t: number;
  /** Translation key of the sentence. */
  key: string;
  params: Record<string, string>;
  fullParams: Record<string, string>;
  target: HomeTarget;
}

type Describe = (e: HandledEvent, fmt: HomeFormat) => { key: string; names?: Record<string, string>; plain?: Record<string, string> } | null;

const FEED = 'wingman.home.handled.feed.';
const named = (key: string, param: string): Describe => (e) => {
  const v = e.detail?.trim();
  return v ? { key: `${FEED}${key}`, names: { [param]: v } } : { key: `${FEED}${key}None` };
};
const plainKey = (key: string): Describe => () => ({ key: `${FEED}${key}` });

const FEED_DEFS: Readonly<Record<string, { describe: Describe; target: HomeTarget }>> = {
  'auto.lighting-restored': { describe: e => ({ key: `${FEED}lightingRestored.${e.detail === 'unlock' ? 'unlock' : 'resume'}` }), target: { place: 'lighting' } },
  'auto.lights-off': { describe: e => ({ key: `${FEED}lightsOff.${e.detail === 'lock' ? 'lock' : 'sleep'}` }), target: { place: 'lighting' } },
  'auto.idle-dim': { describe: plainKey('idleDim'), target: { place: 'lighting' } },
  'auto.rgb-recovered': { describe: plainKey('rgbRecovered'), target: { place: 'devices' } },
  'auto.rgb-redetected': { describe: plainKey('rgbRedetected'), target: { place: 'devices' } },
  'auto.rgb-reclaimed': { describe: named('rgbReclaimed', 'app'), target: { place: 'devices' } },
  'auto.conflict-ended': { describe: named('conflictEnded', 'app'), target: { place: 'settings', with: { section: 'general' } } },
  'auto.dynamic-lighting-off': { describe: plainKey('dynamicLightingOff'), target: { place: 'lighting' } },
  'auto.setup-restored': { describe: plainKey('setupRestored'), target: { place: 'profiles' } },
  'auto.profile-switched': { describe: named('profileSwitched', 'profile'), target: { place: 'profiles' } },
  'auto.focus-on': { describe: named('focusOn', 'trigger'), target: { place: 'monitoring', with: { range: '7d' } } },
  'auto.focus-off': {
    describe: (e, fmt) => {
      const sec = secondsOf(e.detail);
      return sec >= MIN_FOCUS_HELD_SEC ? { key: `${FEED}focusOff`, plain: { duration: fmt.duration(sec * 1000) } } : { key: `${FEED}focusOffNone` };
    },
    target: { place: 'monitoring', with: { range: '7d' } },
  },
  'auto.fan-retaken': { describe: plainKey('fanRetaken'), target: { place: 'cooling' } },
  'auto.gpu-fan-handoff': { describe: named('gpuFanHandoff', 'gpu'), target: { place: 'cooling' } },
  'auto.fans-watchdog': { describe: plainKey('fansWatchdog'), target: { place: 'cooling' } },
  'auto.fan-curve-healed': { describe: plainKey('fanCurveHealed'), target: { place: 'cooling' } },
  'auto.device-reconnected': { describe: named('deviceReconnected', 'device'), target: { place: 'devices' } },
  'auto.settings-rescued': { describe: plainKey('settingsRescued'), target: { place: 'settings', with: { section: 'general' } } },
  'auto.updated': { describe: named('updated', 'version'), target: { place: 'settings', with: { section: 'general' } } },
  'auto.alert': { describe: named('alert', 'sensor'), target: { place: 'diagnostics', with: { sub: 'summary' } } },
  thermalGuard: {
    describe: (e, fmt) => {
      const peak = guardPeakC(e.detail);
      return peak === null ? { key: `${FEED}guard` } : { key: `${FEED}guardPeak`, plain: { temp: fmt.temp(peak) } };
    },
    target: { place: 'cooling' },
  },
};

/** The latest handled events as sentences. A kind this client does not know yet is skipped, never shown raw. */
export function buildHandledFeed(events: readonly HandledEvent[], fmt: HomeFormat, limit = HANDLED_FEED_COUNT): HandledFeedItem[] {
  const items: HandledFeedItem[] = [];
  const sorted = events.filter(e => isHandledKind(e.kind)).sort((a, b) => b.t - a.t);
  for (const e of sorted) {
    if (items.length >= limit) break;
    const def = Object.hasOwn(FEED_DEFS, e.kind) ? FEED_DEFS[e.kind] : null;
    const d = def?.describe(e, fmt);
    const category = CATEGORY[e.kind];
    if (!def || !d || !category) continue;
    const full = { ...d.names, ...d.plain };
    const short = Object.fromEntries(Object.entries(d.names ?? {}).map(([k, v]) => [k, shortenName(v)]));
    items.push({ id: e.id, category, t: e.t, key: d.key, params: { ...short, ...d.plain }, fullParams: full, target: def.target });
  }
  return items;
}
