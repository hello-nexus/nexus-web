// Custom (Shader Studio) effects stored by the service and run as `custom:<id>` effect keys.

import { useEffect, useSyncExternalStore } from 'react';
import { authFetchWithStatus, deleteService, fetchService, postService } from './service';
import type { EffectDef } from '../types/lighting';
import { isCodeKind, parseCodeRecipe } from '../lib/codeRecipe';

export const CUSTOM_EFFECT_PREFIX = 'custom:';

export const isCustomEffectKey = (key: string | null | undefined): key is `custom:${string}` =>
  !!key && key.startsWith(CUSTOM_EFFECT_PREFIX);

export const customEffectKey = (id: string) => `${CUSTOM_EFFECT_PREFIX}${id}`;

export const customEffectId = (key: string) => key.slice(CUSTOM_EFFECT_PREFIX.length);

export interface CustomEffectEntry {
  id: string;
  name: string;
  /** The studio recipe as JSON; opaque to the service. */
  recipe: string;
  /** Unix ms; also the thumbnail cache version. */
  updatedAt: number;
  /** Short SHA-256 hex digest of the stored fragment shader; unchanged on name-only renames. Absent on older services. */
  fragHash?: string;
  audio: boolean;
  /** The Marketplace listing this effect was downloaded from or published as. */
  marketId?: string | null;
  /** That listing's author; equal to the signed-in username when this account published it. */
  marketAuthor?: string | null;
  /** True when installed from the Marketplace; null on effects saved before the service recorded it. */
  downloaded?: boolean | null;
}

let snapshot: CustomEffectEntry[] = [];
let loaded = false;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: CustomEffectEntry[]): void {
  snapshot = next;
  loaded = true;
  listeners.forEach(l => l());
}

export function getCustomEffects(): CustomEffectEntry[] {
  return snapshot;
}

export function customEffectsLoaded(): boolean {
  return loaded;
}

export function refreshCustomEffects(): Promise<void> {
  // An older service answers the unknown route with the SPA page, which fails to parse.
  inflight ??= fetchService<CustomEffectEntry[]>('/lighting/custom-effects')
    .then(list => { if (Array.isArray(list)) publish(list); })
    .catch(() => {})
    .finally(() => { inflight = null; });
  return inflight;
}

/** Saves (creates or replaces) an effect; the service compile-checks `frag` and returns its error text on a reject. */
export async function putCustomEffect(
  id: string,
  // Omitted market fields keep the stored link.
  body: { name: string; recipe: string; frag: string; marketId?: string; marketAuthor?: string; downloaded?: boolean },
): Promise<{ entry: CustomEffectEntry } | { error: string }> {
  const { response, status } = await authFetchWithStatus(`/lighting/custom-effects/${encodeURIComponent(id)}`, { method: 'PUT', body });
  if (!response) return { error: `HTTP ${status || 'unreachable'}` };
  // Rejections use the ApiResponse envelope: `error: true` with the reason in `msg`.
  const json = await response.json().catch(() => null) as (CustomEffectEntry & { error?: unknown; msg?: string }) | null;
  if (!response.ok || !json || json.error) {
    return { error: json?.msg ?? (typeof json?.error === 'string' ? json.error : `HTTP ${status}`) };
  }
  const i = snapshot.findIndex(e => e.id === id);
  publish(i < 0 ? [...snapshot, json] : snapshot.map(e => (e.id === id ? json : e)));
  return { entry: json };
}

export type RenameCustomEffectResult =
  | { entry: CustomEffectEntry }
  | { error: string; taken?: boolean };

/** Changes only an effect's name, in the service, so the source and recipe it holds (which Wingman may have just changed) are never sent back. */
export async function renameCustomEffect(id: string, name: string): Promise<RenameCustomEffectResult> {
  const { response, status } = await authFetchWithStatus(`/lighting/custom-effects/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } });
  if (!response) return { error: `HTTP ${status || 'unreachable'}` };
  const json = await response.json().catch(() => null) as (CustomEffectEntry & { error?: unknown; msg?: string }) | null;
  if (!response.ok || !json || json.error) {
    const error = json?.msg ?? (typeof json?.error === 'string' ? json.error : `HTTP ${status}`);
    // 409 is the service's name-collision status; match the message too for an older service returning 400.
    const taken = status === 409 || error === 'another effect already uses this name';
    return taken ? { error, taken: true } : { error };
  }
  publish(snapshot.map(e => (e.id === id ? json : e)));
  return { entry: json };
}

const reportedPreviewErrors = new Set<string>();
const MAX_REPORTED = 200;

/** Tells the service the effect preview could not compile this effect's source, once per source, so Wingman can read it. */
export function reportCustomEffectPreviewError(id: string, frag: string, error: string): void {
  if (!error.trim()) return;
  const key = `${id}:${frag.length}:${hashString(frag)}`;
  if (reportedPreviewErrors.has(key)) return;
  if (reportedPreviewErrors.size >= MAX_REPORTED) reportedPreviewErrors.clear();
  reportedPreviewErrors.add(key);
  void postService(`/lighting/custom-effects/${encodeURIComponent(id)}/preview-error`, { error, frag }).catch(() => null);
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h;
}

/** False when the service did not confirm the delete; the entry then stays listed. */
export async function deleteCustomEffect(id: string): Promise<boolean> {
  const ok = await deleteService(`/lighting/custom-effects/${encodeURIComponent(id)}`).catch(() => null);
  if (!ok) return false;
  publish(snapshot.filter(e => e.id !== id));
  return true;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The service's custom effects, fetched on first use while `enabled`. */
export function useCustomEffects(enabled = true): CustomEffectEntry[] {
  const list = useSyncExternalStore(subscribe, getCustomEffects);
  useEffect(() => { if (enabled && !loaded) void refreshCustomEffects(); }, [enabled]);
  return list;
}

/** Whether the saved effect `id` is a code effect (written by Wingman), by its stored recipe alone. */
export function isCodeEffectId(id: string): boolean {
  const entry = snapshot.find(e => e.id === id);
  if (!entry) return false;
  try {
    return isCodeKind(JSON.parse(entry.recipe));
  } catch {
    return false;
  }
}

/** `id` for the Studio to open, or null (the Studio's own default pick) when it names a code effect, which the Studio never opens. */
export function studioTargetId(id: string | null | undefined): string | null {
  return id && !isCodeEffectId(id) ? id : null;
}

interface RecipeShape {
  blocks?: { uid?: unknown; type?: unknown; mods?: Record<string, { source?: unknown }> }[];
  knobs?: { uid?: unknown; key?: unknown }[];
}

/** Block uids the studio compiler names uniforms after (`u_<uid>_<key>`); shared so pins and uniforms agree. */
export const STUDIO_UID_RE = /^[a-z0-9]{1,24}$/;
const KEY_RE = /^[a-z0-9]+$/i;

/**
 * Effect-controls definition for a custom effect: its pinned knobs as params,
 * labeled "<block> - <param>" from the studio's strings. Uniform names follow
 * the studio compiler's `u_<uid>_<key>`.
 */
export function customEffectDef(entry: CustomEffectEntry, t: (key: string) => string): EffectDef {
  let shape: RecipeShape = {};
  try {
    shape = JSON.parse(entry.recipe) as RecipeShape;
  } catch {
    /* unreadable recipe: no knobs */
  }
  // A code effect's sliders and color pickers are the ones its recipe declares; it has no blocks or knobs.
  if (isCodeKind(shape)) {
    const code = parseCodeRecipe(shape);
    return {
      key: customEffectKey(entry.id),
      labelKey: '',
      params: (code?.params ?? []).map(p => ({ name: p.name, label: p.label })),
      // A slot's id is the uniform name less its u_, the form the built-in slots use.
      ...(code?.colors ? { colors: code.colors.map(c => ({ id: c.name.slice(2), labelKey: '', label: c.label })), keepsContrast: true } : {}),
      audio: entry.audio,
    };
  }
  const types = new Map((shape.blocks ?? []).map(b => [b.uid, b.type]));
  const params = (shape.knobs ?? [])
    .filter((k): k is { uid: string; key: string } =>
      typeof k.uid === 'string' && STUDIO_UID_RE.test(k.uid) && typeof k.key === 'string' && KEY_RE.test(k.key) && types.has(k.uid))
    .map(k => ({
      name: `u_${k.uid}_${k.key}`,
      label: `${t(`lighting.studio.block.${String(types.get(k.uid))}`)} - ${t(`lighting.studio.param.${k.key}`)}`,
    }));
  // The shader's `_s` uniform for each sensor-driven param, named like its knob.
  const sensors = (shape.blocks ?? []).flatMap(b => (typeof b.uid === 'string' && STUDIO_UID_RE.test(b.uid)
    ? Object.entries(b.mods ?? {})
      .filter(([key, mod]) => KEY_RE.test(key) && mod?.source === 'sensor')
      .map(([key]) => ({
        name: `u_${b.uid as string}_${key}_s`,
        label: `${t(`lighting.studio.block.${String(b.type)}`)} - ${t(`lighting.studio.param.${key}`)}`,
      }))
    : []));
  return { key: customEffectKey(entry.id), labelKey: '', params, sensors, audio: entry.audio };
}
