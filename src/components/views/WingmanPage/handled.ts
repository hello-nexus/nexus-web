import type { HomeFormat } from './homeInsights';
import { shortenName } from './homeSummary';
import type { HomeTarget } from './homeTargets';
import { isAutoEventKind } from '../../../api/monitoringEvents';

const DAY_MS = 86_400_000;
export const HANDLED_DAYS = 7;
export const HANDLED_FEED_COUNT = 8;
/** Held time under this reads as noise, so the focus-off line names no duration. */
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

export type HandledCategory =
  | 'lighting' | 'idleDim' | 'conflicts' | 'dynamicLighting' | 'rgb' | 'devices' | 'fans'
  | 'guard' | 'focus' | 'setup' | 'updates' | 'alerts' | 'scan';

const CATEGORY_KINDS: Readonly<Record<HandledCategory, readonly string[]>> = {
  lighting: ['auto.lighting-restored', 'auto.lights-off'],
  guard: ['thermalGuard'],
  conflicts: ['auto.conflict-ended'],
  devices: ['auto.device-reconnected'],
  fans: ['auto.fan-retaken', 'auto.gpu-fan-handoff', 'auto.fans-watchdog', 'auto.fan-curve-healed'],
  rgb: ['auto.rgb-recovered', 'auto.rgb-redetected', 'auto.rgb-reclaimed'],
  idleDim: ['auto.idle-dim'],
  dynamicLighting: ['auto.dynamic-lighting-off'],
  focus: ['auto.focus-on', 'auto.focus-off'],
  setup: ['auto.setup-restored', 'auto.settings-rescued', 'auto.profile-switched'],
  updates: ['auto.updated'],
  alerts: ['auto.alert'],
  scan: ['auto.scan-checked'],
};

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

const CATEGORY: Readonly<Record<string, HandledCategory>> = Object.fromEntries(
  Object.entries(CATEGORY_KINDS).flatMap(([id, kinds]) => kinds.map(k => [k, id as HandledCategory])),
);

/** How many things Nexus did on its own that this client can describe; the daily check is a feed line, not a tally entry. */
export const handledCount = (events: readonly HandledEvent[]): number => events.filter(e => Object.hasOwn(CATEGORY, e.kind) && CATEGORY[e.kind] !== 'scan').length;

export interface HandledFeedItem {
  id: number;
  category: HandledCategory;
  t: number;
  /** Translation key of the sentence. */
  key: string;
  params: Record<string, string>;
  fullParams: Record<string, string>;
  /** Set when the sentence has plural forms: they follow this number. */
  count?: number;
  /** `scan` opens the Scan tab, which is not a place the command palette can open. */
  target: HomeTarget | 'scan';
}

type Describe = (e: HandledEvent, fmt: HomeFormat) => { key: string; names?: Record<string, string>; plain?: Record<string, string>; count?: number } | null;

const FEED = 'wingman.home.handled.feed.';

/** The counts in `items=144;new=3;recommended=9`; null unless both numbers are there. */
function scanDetail(detail: string | null): { items: number; fresh: number } | null {
  const num = (name: string) => {
    const m = detail ? new RegExp(`(?:^|;)${name}=(\\d{1,6})(?:;|$)`).exec(detail) : null;
    return m ? Number(m[1]) : null;
  };
  const items = num('items');
  const fresh = num('new');
  return items !== null && fresh !== null ? { items, fresh } : null;
}
const named = (key: string, param: string): Describe => (e) => {
  const v = e.detail?.trim();
  return v ? { key: `${FEED}${key}`, names: { [param]: v } } : { key: `${FEED}${key}None` };
};
const plainKey = (key: string): Describe => () => ({ key: `${FEED}${key}` });

const FEED_DEFS: Readonly<Record<string, { describe: Describe; target: HomeTarget | 'scan' }>> = {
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
  'auto.scan-checked': {
    describe: (e, fmt) => {
      const found = scanDetail(e.detail);
      return found ? { key: `${FEED}scanChecked`, count: found.items, plain: { items: fmt.whole(found.items), new: fmt.whole(found.fresh) } } : { key: `${FEED}scanCheckedNone` };
    },
    target: 'scan',
  },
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
    items.push({ id: e.id, category, t: e.t, key: d.key, params: { ...short, ...d.plain }, fullParams: full, count: d.count, target: def.target });
  }
  return items;
}
