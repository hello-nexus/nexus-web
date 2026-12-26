import { DRAFT_SESSION_PREFIX } from '../../../hooks/useWidgetSessions';
import {
  fetchAnimateSettings,
  fetchCurrentSync,
  setLightingPaused,
  startAnimate,
  type AnimateSettings,
} from '../../../api/lighting';
import { CUSTOM_EFFECT_PREFIX } from '../../../api/customEffects';
import type { WingmanExchange } from '../../../api/wingman';
import { publishControlSync } from '../../../lib/controlSync';
import { defaultStateFor, type EffectState } from '../../../types/lighting';
import type { SavedCodeEffect } from '../../../panel/widgets/lighting/studio/studioLibrary';
import { MAX_ASK_CHARS } from './wingmanUtils';

type T = (key: string, params?: Record<string, string | number>) => string;

const EFFECT_ID_RE = /^[a-z0-9]{1,32}$/;

/** Prefix for a saved lighting effect's server-side session key (`effect-<id>`). */
export const LIGHTING_SESSION_PREFIX = 'effect-';

/** Prefix for an unsaved lighting effect's draft session key (`draft-effect-<token>`), distinct from widget drafts. */
export const LIGHTING_DRAFT_PREFIX = `${DRAFT_SESSION_PREFIX}effect-`;

export const isLightingSessionKey = (key: string): boolean =>
  key.startsWith(LIGHTING_SESSION_PREFIX) && EFFECT_ID_RE.test(key.slice(LIGHTING_SESSION_PREFIX.length));
export const isLightingDraftKey = (key: string): boolean => key.startsWith(LIGHTING_DRAFT_PREFIX);
export const isWidgetDraftKey = (key: string): boolean =>
  key.startsWith(DRAFT_SESSION_PREFIX) && !isLightingDraftKey(key);

/** Server-side session key for a saved lighting effect (`effect-<id>`). */
export function lightingSessionKey(effectId: string): string {
  return `${LIGHTING_SESSION_PREFIX}${effectId}`;
}

/** The lighting effect id behind an `effect-<id>` session key, or null for any other key. */
export function effectIdFromSessionKey(key: string): string | null {
  return isLightingSessionKey(key) ? key.slice(LIGHTING_SESSION_PREFIX.length) : null;
}

/** Fresh draft key for a lighting effect not created yet. Matches the service's `^draft-effect-[A-Za-z0-9]{8,64}$` rule. */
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

/** The ask text for a lighting effect request; a target effect turns it into an update by id. */
export function lightingAskPrompt(t: T, request: string, target: SavedCodeEffect | null): string {
  return target
    ? t('wingman.lighting.askUpdate', { name: `${target.name} (${target.id})`, request })
    : t('wingman.lighting.askCreate', { request });
}

/** The fixed wording around the request does not count against the ask limit. */
export function lightingTextLimit(t: T, target: SavedCodeEffect | null): number {
  return Math.max(1, MAX_ASK_CHARS - lightingAskPrompt(t, '', target).length);
}

const SUMMARY_KEY_PREFIX_RE = /^\{"ok"\s*:\s*true\s*,\s*"key"\s*:\s*"custom:([a-z0-9]{1,32})"(?=[,}])/;

function effectSaveFromSummary(summary: string): { id: string; created: boolean } | null {
  if (!summary.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(summary) as { ok?: unknown; key?: unknown; status?: unknown };
    if (
      parsed
      && typeof parsed === 'object'
      && parsed.ok === true
      && typeof parsed.key === 'string'
      && parsed.key.startsWith(CUSTOM_EFFECT_PREFIX)
    ) {
      const id = parsed.key.slice(CUSTOM_EFFECT_PREFIX.length);
      if (!EFFECT_ID_RE.test(id)) return null;
      const created = typeof parsed.status !== 'string' || parsed.status === 'created';
      return { id, created };
    }
    return null;
  } catch {
    // The service summarizes action output at 200 chars, which can truncate a trailing note field.
    const match = SUMMARY_KEY_PREFIX_RE.exec(summary);
    if (!match?.[1]) return null;
    return { id: match[1], created: !summary.includes('"status":"replaced"') };
  }
}

/**
 * All lighting effect ids saved via `create_lighting_effect` in this exchange, without repeats:
 * newly created effects first (in call order), then replaced effects (in call order), matching the service's AttachDraft order.
 */
export function writtenEffectIdsFromExchange(exchange: WingmanExchange): string[] {
  const created: string[] = [];
  const replaced: string[] = [];
  for (const action of exchange.actions) {
    if (!action.ok || action.tool !== 'create_lighting_effect') continue;
    const saved = effectSaveFromSummary(action.summary);
    if (!saved) continue;
    if (saved.created) {
      if (!created.includes(saved.id)) created.push(saved.id);
    } else if (!replaced.includes(saved.id)) {
      replaced.push(saved.id);
    }
  }
  for (const id of replaced) {
    if (!created.includes(id)) created.push(id);
  }
  return created;
}

/** The primary lighting effect id this exchange saved (first newly created, else first replaced), or null. */
export function createdEffectIdFromExchange(exchange: WingmanExchange): string | null {
  return writtenEffectIdsFromExchange(exchange)[0] ?? null;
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
    params: Object.fromEntries([
      ...effect.recipe.params.map(p => [p.name, p.def]),
      ...(effect.recipe.colors ?? []).flatMap(c => [[`${c.name}Hue`, c.hue], [`${c.name}Sat`, c.sat], [`${c.name}Val`, c.val]]),
    ]),
  };
}

/** Resolves an effect's saved Lighting-page look (saved state, else selected preset slot, else defaults). */
export function savedEffectLook(settings: AnimateSettings | null, key: string): EffectState {
  const bundle = settings?.templates?.[key];
  const slot = bundle?.slots?.length
    ? bundle.slots[Math.min(Math.max(bundle.selected ?? 0, 0), bundle.slots.length - 1)] ?? undefined
    : undefined;
  const saved = settings?.states?.[key] ?? slot;
  if (!saved) return defaultStateFor(key);
  return {
    ...defaultStateFor(key),
    ...saved,
    params: { ...(saved.params ?? {}) },
    ...(saved.sensors ? { sensors: saved.sensors } : {}),
  };
}

/**
 * Applies a lighting effect on devices using its saved Lighting-page look and the same headless-start route the
 * Lighting page uses, resuming after startAnimate succeeds when re-applying a paused identical effect.
 * On failure the live pause state is left untouched.
 */
export async function applyLightingEffect(effectKey: string): Promise<boolean> {
  const [sync, settings] = await Promise.all([
    fetchCurrentSync().catch(() => null),
    fetchAnimateSettings().catch(() => null),
  ]);
  if (!sync || !settings) return false;
  const look = savedEffectLook(settings, effectKey);
  const started = await startAnimate(
    effectKey,
    look.speed,
    look.intensity,
    look.hue,
    look.colorize,
    look.saturation,
    look.contrast,
    look.params,
    true,
    look.sensors,
  ).catch(() => null);
  if (!started || (typeof started === 'object' && 'error' in started && (started as { error?: unknown }).error)) {
    return false;
  }
  // Switching to a different effect clears _paused inside LightingEngine.SetEffect atomically;
  // only re-applying the already running paused effect needs an explicit unpause after startAnimate succeeds.
  if (sync.paused && sync.sync === effectKey) {
    const resumed = await setLightingPaused(false).catch(() => null);
    if (!resumed) return false;
  }
  publishControlSync({ domain: 'lighting', mode: 'animate', rawSync: effectKey, effect: effectKey });
  return true;
}
