import type { LightingColorAdjust, Pin } from '../../../../api/lighting';
import type { EffectTemplateBundle, LightingMode } from '../../../../types/lighting';
import type { PostProcessState } from '../effecteditor/types';
import type { DeviceStack } from './deviceStacks';

/** The running look: what the global mode is playing. */
export interface RunningLook {
  mode: LightingMode;
  activeEffect: string;
  globalColor: string;
  /** Simple mode's reverse switch: browser-local, and the sign of the running speed. */
  reversed: boolean;
}

/** A device's color trim and its brightness (0..100), which the tuning modal writes together. */
export type DeviceTuning = LightingColorAdjust & { brightness: number };

/**
 * What an edit is about to change. An entry records, and undo/redo restores, only these
 * parts, so an edit made elsewhere to anything else is never written over.
 */
export interface LookTouch {
  running?: boolean;
  /** Effect keys whose template bundle the edit changes. */
  templateKeys?: readonly string[];
  /** Device ids whose pin the edit changes. */
  pinIds?: readonly string[];
  stacks?: boolean;
  screenPP?: boolean;
  mediaPP?: boolean;
  brightness?: boolean;
  /** Device ids whose color trim or brightness the edit changes. */
  adjustIds?: readonly string[];
  /** Device ids the edit renames. */
  nameIds?: readonly string[];
}

/** The touched parts as they were. A part that had not loaded when captured is absent, so restoring never invents it. */
export interface LookParts {
  running?: RunningLook;
  templates?: Record<string, EffectTemplateBundle>;
  /** Null: the device wore no pin. */
  pins?: Record<string, Pin | null>;
  stacks?: DeviceStack[];
  screenPP?: PostProcessState;
  mediaPP?: PostProcessState;
  /** Master brightness percent. */
  brightness?: number;
  adjusts?: Record<string, DeviceTuning>;
  /** The custom name a device wore; '' for none. */
  names?: Record<string, string>;
}

/** What was loaded when the parts were captured. */
export interface LookSources {
  running: RunningLook;
  templates: Record<string, EffectTemplateBundle>;
  templatesLoaded: boolean;
  pins: Readonly<Record<string, Pin>>;
  pinsLoaded: boolean;
  stacks: DeviceStack[];
  stacksLoaded: boolean;
  screenPP: PostProcessState;
  mediaPP: PostProcessState;
  brightness: number | null;
  /** Trim and brightness of a device, null when its card has not loaded. */
  tuningOf: (id: string) => DeviceTuning | null;
  /** The custom name a device wears ('' for none), null when its card has not loaded. */
  nameOf: (id: string) => string | null;
}

export function captureParts(touch: LookTouch, src: LookSources): LookParts {
  const parts: LookParts = {};
  if (touch.running) parts.running = { ...src.running };
  if (touch.templateKeys?.length && src.templatesLoaded) {
    const templates: Record<string, EffectTemplateBundle> = {};
    for (const k of touch.templateKeys) if (src.templates[k]) templates[k] = src.templates[k];
    if (Object.keys(templates).length > 0) parts.templates = templates;
  }
  if (touch.pinIds?.length && src.pinsLoaded) {
    parts.pins = Object.fromEntries(touch.pinIds.map(id => [id, src.pins[id] ?? null]));
  }
  if (touch.stacks && src.stacksLoaded) parts.stacks = src.stacks;
  if (touch.screenPP) parts.screenPP = src.screenPP;
  if (touch.mediaPP) parts.mediaPP = src.mediaPP;
  if (touch.brightness && src.brightness !== null) parts.brightness = src.brightness;
  if (touch.adjustIds?.length) {
    const adjusts: Record<string, DeviceTuning> = {};
    for (const id of touch.adjustIds) { const t = src.tuningOf(id); if (t) adjusts[id] = t; }
    if (Object.keys(adjusts).length > 0) parts.adjusts = adjusts;
  }
  if (touch.nameIds?.length) {
    const names: Record<string, string> = {};
    for (const id of touch.nameIds) { const n = src.nameOf(id); if (n !== null) names[id] = n; }
    if (Object.keys(names).length > 0) parts.names = names;
  }
  return parts;
}

/** The touch that captures the same parts again, for the entry redo needs. */
export function touchOf(parts: LookParts): LookTouch {
  return {
    running: parts.running !== undefined,
    templateKeys: parts.templates ? Object.keys(parts.templates) : undefined,
    pinIds: parts.pins ? Object.keys(parts.pins) : undefined,
    stacks: parts.stacks !== undefined,
    screenPP: parts.screenPP !== undefined,
    mediaPP: parts.mediaPP !== undefined,
    brightness: parts.brightness !== undefined,
    adjustIds: parts.adjusts ? Object.keys(parts.adjusts) : undefined,
    nameIds: parts.names ? Object.keys(parts.names) : undefined,
  };
}

export function isEmptyParts(parts: LookParts): boolean {
  return Object.keys(parts).length === 0;
}

export interface LookDiff {
  /** Pins to write, one group per distinct target pin (null unpins). */
  pinGroups: { ids: string[]; pin: Pin | null }[];
  stacks: boolean;
  screenPP: boolean;
  mediaPP: boolean;
  /** Effect keys whose bundle differs. */
  templateKeys: string[];
  running: boolean;
  brightness: boolean;
  /** Trim writes, one group per distinct target tuning. */
  adjustGroups: { ids: string[]; tuning: DeviceTuning }[];
  /** Devices to rename, with the name to give ('' clears it). */
  renames: { id: string; name: string }[];
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** What has to be written to take `current` to `target`; both hold the same touched parts, and an unchanged part is left alone. */
export function diffParts(current: LookParts, target: LookParts): LookDiff {
  const groups = new Map<string, { ids: string[]; pin: Pin | null }>();
  for (const [id, want] of Object.entries(target.pins ?? {})) {
    if (same(current.pins?.[id] ?? null, want)) continue;
    const key = JSON.stringify(want);
    const group = groups.get(key);
    if (group) group.ids.push(id); else groups.set(key, { ids: [id], pin: want });
  }
  const adjustGroups = new Map<string, { ids: string[]; tuning: DeviceTuning }>();
  for (const [id, want] of Object.entries(target.adjusts ?? {})) {
    if (same(current.adjusts?.[id], want)) continue;
    const key = JSON.stringify(want);
    const group = adjustGroups.get(key);
    if (group) group.ids.push(id); else adjustGroups.set(key, { ids: [id], tuning: want });
  }
  const renames = Object.entries(target.names ?? {})
    .filter(([id, name]) => current.names?.[id] !== name)
    .map(([id, name]) => ({ id, name }));
  return {
    adjustGroups: [...adjustGroups.values()],
    renames,
    pinGroups: [...groups.values()],
    stacks: target.stacks !== undefined && !same(current.stacks, target.stacks),
    screenPP: target.screenPP !== undefined && !same(current.screenPP, target.screenPP),
    mediaPP: target.mediaPP !== undefined && !same(current.mediaPP, target.mediaPP),
    templateKeys: Object.keys(target.templates ?? {}).filter(k => !same(current.templates?.[k], target.templates?.[k])),
    running: target.running !== undefined && !same(current.running, target.running),
    brightness: target.brightness !== undefined && current.brightness !== target.brightness,
  };
}

/** `current` with only the bundles named by `keys` taken from `target`, so an edit made elsewhere to another effect survives. */
export function mergeTemplateKeys(
  current: Record<string, EffectTemplateBundle>,
  target: Record<string, EffectTemplateBundle>,
  keys: readonly string[],
): Record<string, EffectTemplateBundle> {
  const next = { ...current };
  for (const k of keys) if (k in target) next[k] = target[k];
  return next;
}
