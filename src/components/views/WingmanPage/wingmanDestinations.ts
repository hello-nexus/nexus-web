import type { SearchSignal } from '../../../search/signals';
import { requestCoolingFan } from '../../../lib/coolingFanIntent';
import { fireSearchSignal } from '../../../search/signals';
import { stageMonitoringView } from '../../../panel/widgets/monitoring/monitoringRangeNav';

export interface WingmanDestination {
  /** App view id, as `goView` takes it. */
  view: string;
  /** Subtab of that view. */
  subtab?: string;
  /** Fired after navigating, for a control the route alone cannot open. */
  signal?: SearchSignal;
}

/** A destination resolved against the params an option or app passed. */
export interface WingmanOpenPlan extends WingmanDestination {
  /** Hands page state to the destination; runs before the navigation. */
  stage?: () => void;
}

/** The wire params of an option: strings only, already trimmed by the service. */
export type WingmanOpenParams = Readonly<Record<string, string>> | undefined;

/**
 * Destination ids a Wingman option may open, and the in-app route behind each.
 * The service owns the id list; an id missing here renders no button.
 */
const DESTINATIONS: Readonly<Record<string, WingmanDestination>> = {
  'lighting': { view: 'lighting' },
  'lighting.studio': { view: 'lighting', signal: 'open-studio' },
  'cooling': { view: 'cooling' },
  'monitoring': { view: 'monitoring' },
  'diagnostics': { view: 'diagnostics' },
  'profiles': { view: 'profiles' },
  'frames': { view: 'frames' },
  'screentime': { view: 'screentime' },
  'devices': { view: 'devices' },
  'settings': { view: 'settings' },
  'settings.wingman': { view: 'settings', subtab: 'wingman' },
  'wingman.scan': { view: 'wingman', subtab: 'scan' },
};

const MAX_TEXT = 120;
// A game key is `<store>:<slug>`; the slug is the name's letters and digits (GameCatalog.BuildGameKey). It goes into the route unencoded, so nothing else may pass.
const GAME_KEY = /^[a-z0-9]{1,24}:[\p{L}\p{N}]{1,100}$/u;
const METRICS: ReadonlySet<string> = new Set(['cpu', 'gpu', 'memory', 'storage', 'network']);
const SETTINGS_SECTIONS: ReadonlySet<string> = new Set(['general', 'appearance', 'lighting-cooling', 'monitoring', 'hotkeys', 'privacy', 'wingman']);
// The wire says thermals; the Diagnostics route key for that tab is cooling.
const DIAGNOSTICS_SECTIONS: Readonly<Record<string, string>> = { summary: 'summary', thermals: 'cooling', storage: 'storage', memory: 'memory', system: 'system' };
const SCREENTIME_SECTIONS: ReadonlySet<string> = new Set(['day', 'week', 'month', 'app']);
const UNIT_MS: Readonly<Record<string, number>> = { m: 60_000, h: 3_600_000, d: 86_400_000 };

export function wingmanDestination(id: string): WingmanDestination | null {
  return Object.hasOwn(DESTINATIONS, id) ? DESTINATIONS[id] : null;
}

function text(params: WingmanOpenParams, key: string): string | null {
  const v = params && Object.hasOwn(params, key) ? params[key] : undefined;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  // eslint-disable-next-line no-control-regex
  return s.length > 0 && s.length <= MAX_TEXT && !/[\u0000-\u001f\u007f]/.test(s) ? s : null;
}

function pick(params: WingmanOpenParams, key: string, allowed: ReadonlySet<string>): string | null {
  const v = text(params, key)?.toLowerCase();
  return v && allowed.has(v) ? v : null;
}

/** The window a monitoring open frames, or null when it names none that holds together. */
export function monitoringWindow(params: WingmanOpenParams, now: number): { from: number; to: number } | null {
  const range = /^([1-9]\d{0,2})([mhd])$/.exec(text(params, 'range')?.toLowerCase() ?? '');
  if (range) return { from: now - Number(range[1]) * UNIT_MS[range[2]], to: now };
  const from = Date.parse(text(params, 'from') ?? '');
  if (Number.isNaN(from)) return null;
  const toText = text(params, 'to');
  const to = toText === null ? now : Date.parse(toText);
  return Number.isNaN(to) || from >= to ? null : { from, to };
}

/** Resolves an id and its params to a route plus the page state to stage; params the page cannot honor are dropped. */
export function resolveWingmanOpen(id: string, params: WingmanOpenParams, now = Date.now()): WingmanOpenPlan | null {
  const dest = wingmanDestination(id);
  if (!dest) return null;
  switch (id) {
    case 'monitoring': {
      const window = monitoringWindow(params, now);
      const app = text(params, 'app');
      const metric = pick(params, 'metric', METRICS);
      return {
        ...dest,
        ...(metric ? { subtab: metric } : {}),
        ...(window || app ? { stage: () => stageMonitoringView({ ...(window ?? {}), ...(app ? { app } : {}) }, now) } : {}),
      };
    }
    case 'diagnostics': {
      const key = text(params, 'section')?.toLowerCase() ?? '';
      return Object.hasOwn(DIAGNOSTICS_SECTIONS, key) ? { ...dest, subtab: DIAGNOSTICS_SECTIONS[key] } : dest;
    }
    case 'cooling': {
      const fan = text(params, 'fan');
      return fan ? { ...dest, stage: () => requestCoolingFan(fan) } : dest;
    }
    case 'frames': {
      const game = text(params, 'game');
      return game && GAME_KEY.test(game) ? { ...dest, subtab: game } : dest;
    }
    case 'screentime': {
      const section = pick(params, 'section', SCREENTIME_SECTIONS);
      return section ? { ...dest, subtab: section } : dest;
    }
    case 'settings': {
      const section = pick(params, 'section', SETTINGS_SECTIONS);
      return section ? { ...dest, subtab: section } : dest;
    }
    default:
      return dest;
  }
}

/** Stages, navigates and fires the signal for one open; false when the id names no destination. */
export function performWingmanOpen(
  host: { goView: (view: string, subtab?: string | null) => void },
  id: string,
  params: WingmanOpenParams,
  fire: (signal: SearchSignal) => void,
): boolean {
  const plan = resolveWingmanOpen(id, params);
  if (!plan) return false;
  plan.stage?.();
  host.goView(plan.view, plan.subtab ?? null);
  if (plan.signal) fire(plan.signal);
  return true;
}

/**
 * The one entry point for opening a place with context: Wingman options, history entries and apps all go through it.
 * Returns false when `id` names no destination; params the page cannot honor are dropped and the page still opens.
 */
export function openDestination(
  host: { goView: (view: string, subtab?: string | null) => void },
  id: string,
  params?: WingmanOpenParams,
): boolean {
  return performWingmanOpen(host, id, params, fireSearchSignal);
}
