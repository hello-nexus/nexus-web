import type { WingmanAction, WingmanExchange } from '../../../api/wingman';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Tools that change something. Reads (get_*, list_*, query_*) are never history. */
const MUTATING_TOOLS: ReadonlySet<string> = new Set([
  'set_static_color',
  'set_brightness',
  'stop_lighting',
  'apply_lighting_scenario',
  'set_global_fan_speed',
  'set_fan_curve',
  'apply_cooling_preset',
  'calibrate_fans',
  'apply_profile',
]);

export interface HistoryEntry {
  key: string;
  exchangeId: string;
  /** Index of the action in its exchange, as the run route expects. */
  index: number;
  ts: string;
  action: WingmanAction;
}

/** A change that took effect: a mutating tool that succeeded. */
export function isHistoryAction(action: WingmanAction): boolean {
  return action.ok && MUTATING_TOOLS.has(action.tool);
}

/** Every change across the loaded exchanges, newest first. */
export function historyEntries(exchanges: readonly WingmanExchange[]): HistoryEntry[] {
  const out: HistoryEntry[] = [];
  for (const exchange of exchanges) {
    exchange.actions.forEach((action, i) => {
      if (isHistoryAction(action)) out.push({ key: `${exchange.id}:${i}`, exchangeId: exchange.id, index: i, ts: action.ts, action });
    });
  }
  return out.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);

/** Plain-language, translated description of a change from its tool and key args. */
export function describeAction(t: T, action: WingmanAction): string {
  const { tool, args } = action;
  switch (tool) {
    case 'set_static_color': {
      const color = text(args.color);
      return color ? t('wingman.history.lightingColor', { color }) : t('wingman.history.generic');
    }
    case 'set_brightness': {
      const percent = num(args.percent);
      return percent !== null ? t('wingman.history.brightness', { percent }) : t('wingman.history.generic');
    }
    case 'stop_lighting':
      return t('wingman.history.lightingStop');
    case 'apply_lighting_scenario': {
      const scenario = text(args.scenario);
      return scenario ? t('wingman.history.lightingScenario', { scenario }) : t('wingman.history.generic');
    }
    case 'set_global_fan_speed': {
      const percent = num(args.percent);
      return percent !== null ? t('wingman.history.fanSpeed', { percent }) : t('wingman.history.generic');
    }
    case 'set_fan_curve':
      return t('wingman.history.fanCurve');
    case 'apply_cooling_preset': {
      const preset = text(args.preset);
      return preset ? t('wingman.history.coolingPreset', { preset }) : t('wingman.history.generic');
    }
    case 'calibrate_fans':
      return t('wingman.history.calibrate');
    case 'apply_profile': {
      const profile = text(args.profile);
      return profile ? t('wingman.history.profile', { profile }) : t('wingman.history.generic');
    }
    default:
      return t('wingman.history.generic');
  }
}
