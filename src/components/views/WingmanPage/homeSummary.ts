import type { FpsRangeSession } from '../../../api/fps';
import type { GuardResponse } from '../../../api/cooling';

export const HOME_WINDOW_DAYS = 7;
export const HOME_TEMPERATURE_HOURS = HOME_WINDOW_DAYS * 24;
const DAY_MS = 86_400_000;

export interface HomeGuardCatch { peakC: number; atUtcMs: number }

/** A thermal guard trip inside the window that has ended: the guard stepped in and the PC recovered. */
export function guardCatch(guard: GuardResponse | null, nowMs: number): HomeGuardCatch | null {
  const trip = guard?.lastTrip;
  if (!trip || trip.endedAtUtcMs == null || !Number.isFinite(trip.peakC)) return null;
  if (nowMs - trip.atUtcMs > HOME_WINDOW_DAYS * DAY_MS) return null;
  return { peakC: trip.peakC, atUtcMs: trip.atUtcMs };
}

export interface HomeGaming { ms: number; topGame: string; topGameKey: string; topAvgFps: number | null }

/**
 * Time played in the window (wall clock from start to end; the sessions route has no focused seconds), the most
 * played game and its time-weighted average FPS. A session that began before the window counts only the part
 * inside it. A session reporting no FPS keeps its time but is left out of the average. Null when nothing was played.
 */
export function gamingWeek(sessions: readonly FpsRangeSession[], fromMs: number, toMs: number): HomeGaming | null {
  const perGame = new Map<string, { key: string; name: string; ms: number; fpsMs: number; fpsTime: number }>();
  let total = 0;
  for (const s of sessions) {
    const ms = Math.min(s.endedUtcMs, toMs) - Math.max(s.startedUtcMs, fromMs);
    if (!(ms > 0)) continue;
    total += ms;
    const g = perGame.get(s.gameKey) ?? { key: s.gameKey, name: s.name, ms: 0, fpsMs: 0, fpsTime: 0 };
    g.ms += ms;
    if (Number.isFinite(s.avgFps) && s.avgFps > 0) { g.fpsMs += s.avgFps * ms; g.fpsTime += ms; }
    perGame.set(s.gameKey, g);
  }
  let top: { key: string; name: string; ms: number; fpsMs: number; fpsTime: number } | null = null;
  for (const g of perGame.values()) if (top === null || g.ms > top.ms) top = g;
  if (!top || total <= 0) return null;
  return { ms: total, topGame: top.name, topGameKey: top.key, topAvgFps: top.fpsTime > 0 ? top.fpsMs / top.fpsTime : null };
}

/** The longest single play session inside the window, clipped to it. Null when nothing was played. */
export function longestSession(sessions: readonly FpsRangeSession[], fromMs: number, toMs: number): { ms: number; game: string; gameKey: string } | null {
  let best: { ms: number; game: string; gameKey: string } | null = null;
  for (const s of sessions) {
    const ms = Math.min(s.endedUtcMs, toMs) - Math.max(s.startedUtcMs, fromMs);
    if (ms > 0 && (best === null || ms > best.ms)) best = { ms, game: s.name, gameKey: s.gameKey };
  }
  return best;
}

export type HomeExampleGroup = 'analyze' | 'report' | 'build' | 'tune';

export interface HomeExample {
  id: string;
  group: HomeExampleGroup;
  /** Translation key of the ready prompt. */
  key: string;
  params?: Record<string, string>;
}

/** What this PC's data can ground the prompts in; each is null when unknown and the prompt then reads generally. */
export interface HomeExampleContext {
  topApp: string | null;
  hottestPart: string | null;
  topGame: string | null;
}

/** The one-click prompts, grouped. A prompt names the busiest app, hottest part or most played game when known. */
export function homeExamples(ctx: HomeExampleContext): HomeExample[] {
  const grounded = (id: string, group: HomeExampleGroup, value: string | null, param: string): HomeExample =>
    value
      ? { id, group, key: `wingman.home.example.${id}`, params: { [param]: value } }
      : { id: `${id}General`, group, key: `wingman.home.example.${id}General` };
  const plain = (id: string, group: HomeExampleGroup): HomeExample => ({ id, group, key: `wingman.home.example.${id}` });
  return [
    grounded('appCpu', 'analyze', ctx.topApp, 'app'),
    grounded('hot', 'analyze', ctx.hottestPart, 'part'),
    plain('health', 'analyze'),
    grounded('gamePerf', 'analyze', ctx.topGame, 'game'),
    plain('unusual', 'analyze'),
    plain('scanSlowing', 'analyze'),
    plain('scanFlagged', 'analyze'),
    plain('week', 'report'),
    plain('cooling', 'report'),
    plain('gaming', 'report'),
    plain('screenTime', 'report'),
    plain('tempsWidget', 'build'),
    plain('appsWidget', 'build'),
    plain('networkWidget', 'build'),
    plain('quieter', 'tune'),
    plain('coolerWhenHot', 'tune'),
    plain('scanStartup', 'tune'),
    grounded('lightingGame', 'tune', ctx.topGame, 'game'),
  ];
}

const SUGGESTION_ORDER = ['appCpu', 'hot', 'gamePerf', 'health', 'week', 'unusual'];
const baseId = (e: HomeExample) => e.id.replace(/General$/, '');

/** The few examples Home shows first: ones that name this PC's own app, part or game lead, and the lighting game example always stays. */
export function homeSuggestions(examples: readonly HomeExample[], count = 4): HomeExample[] {
  const lighting = examples.find(e => baseId(e) === 'lightingGame');
  const ranked = SUGGESTION_ORDER.map(id => examples.find(e => baseId(e) === id)).filter((e): e is HomeExample => e !== undefined);
  const ordered = [...ranked.filter(e => e.params !== undefined), ...ranked.filter(e => e.params === undefined)];
  const picks = ordered.slice(0, lighting ? count - 1 : count);
  return lighting ? [...picks, lighting] : picks;
}

const MAX_NAME_CHARS = 24;
// Names that come from other people's software: a bracketed suffix (ASCII or full-width) adds length, not meaning.
const NAME_SUFFIX = /\s*(?:\([^)]*\)|\[[^\]]*\]|\uFF08[^\uFF09]*\uFF09|\u3010[^\u3011]*\u3011)\s*$/;
const NAME_PARAMS = ['app', 'game', 'drive'];

/** User-perceived characters, so a cut never splits an emoji or a combined accent. */
function graphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), x => x.segment);
  }
  return Array.from(text);
}

/** A name short enough for a button label or a sentence: a trailing bracketed suffix is dropped, then the rest is cut with an ellipsis. */
export function shortenName(name: string, max = MAX_NAME_CHARS): string {
  const stripped = name.replace(NAME_SUFFIX, '').trim();
  const base = graphemes(stripped === '' ? name : stripped);
  return base.length > max ? `${base.slice(0, max - 1).join('').trimEnd()}\u2026` : base.join('');
}

/** The same params with every name value shortened, for display; the full params stay for the prompt actually sent. */
export function shortenNameParams(params: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!params) return params;
  return Object.fromEntries(Object.entries(params).map(([k, v]) => [k, NAME_PARAMS.includes(k) ? shortenName(v) : v]));
}
