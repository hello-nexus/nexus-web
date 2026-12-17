import { DRAFT_SESSION_PREFIX } from '../../../hooks/useWidgetSessions';
import type { WingmanExchange } from '../../../api/wingman';
import type { EffectState } from '../../../types/lighting';
import type { SavedCodeEffect } from '../../../panel/widgets/lighting/studio/studioLibrary';
import { MAX_ASK_CHARS } from './wingmanUtils';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Prefix for a saved lighting effect's stable draft session key (passes service IsValidKey without storage). */
export const LIGHTING_SESSION_PREFIX = `${DRAFT_SESSION_PREFIX}fx`;

/** Prefix for an unsaved lighting effect's draft session key, distinct from widget drafts and bound effect keys. */
export const LIGHTING_DRAFT_PREFIX = `${DRAFT_SESSION_PREFIX}newfx`;

export const isLightingSessionKey = (key: string): boolean => key.startsWith(LIGHTING_SESSION_PREFIX);
export const isLightingDraftKey = (key: string): boolean => key.startsWith(LIGHTING_DRAFT_PREFIX);
export const isWidgetDraftKey = (key: string): boolean =>
  key.startsWith(DRAFT_SESSION_PREFIX) && !isLightingSessionKey(key) && !isLightingDraftKey(key);

function fnv1a32(text: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Stable `draft-` key derived from a lighting effect id so each effect keeps its own service session without storage. */
export function lightingSessionKey(effectId: string): string {
  return `${LIGHTING_SESSION_PREFIX}${fnv1a32(effectId, 0x811c9dc5)}${fnv1a32(`fx:${effectId}`, 0x9e3779b1)}`;
}

/** Fresh draft key for a lighting effect not created yet. Matches the service's `^draft-[A-Za-z0-9]{8,64}$` rule. */
export function newLightingDraftSessionKey(): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return LIGHTING_DRAFT_PREFIX + random.replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
}

/** Effects touched during this visit first, newest touch first; the rest follow newest saved first. */
export function orderEffects(effects: readonly SavedCodeEffect[], touched: readonly string[]): SavedCodeEffect[] {
  const rank = (e: SavedCodeEffect) => touched.indexOf(e.id);
  return [...effects].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra < 0 ? 1 : rb < 0 ? -1 : ra - rb;
    return b.updatedAt - a.updatedAt;
  });
}

/** The ask text for a lighting effect request; a target effect turns it into an update by current name. */
export function lightingAskPrompt(t: T, request: string, target: SavedCodeEffect | null): string {
  return target
    ? t('wingman.lighting.askUpdate', { name: target.name, request })
    : t('wingman.lighting.askCreate', { request });
}

/** The fixed wording around the request does not count against the ask limit. */
export function lightingTextLimit(t: T, target: SavedCodeEffect | null): number {
  return Math.max(1, MAX_ASK_CHARS - lightingAskPrompt(t, '', target).length);
}

const SUMMARY_KEY_RE = /"key"\s*:\s*"custom:([^"]+)"/;

/** The id of the lighting effect this exchange last saved via `create_lighting_effect`, or null. */
export function createdEffectIdFromExchange(exchange: WingmanExchange): string | null {
  for (let i = exchange.actions.length - 1; i >= 0; i--) {
    const action = exchange.actions[i];
    if (!action.ok || action.tool !== 'create_lighting_effect') continue;
    const match = SUMMARY_KEY_RE.exec(action.summary);
    if (match?.[1]) return match[1];
  }
  return null;
}

/** Default shader uniform state for previewing a Wingman code effect. */
export function codeEffectState(effect: SavedCodeEffect): EffectState {
  return {
    speed: effect.recipe.speed,
    intensity: 1,
    hue: effect.recipe.hue,
    colorize: 0,
    saturation: effect.recipe.saturation,
    contrast: effect.recipe.contrast,
    params: Object.fromEntries(effect.recipe.params.map(p => [p.name, p.def])),
  };
}
