import type { Pin } from '../../../../api/lighting';
import type { EffectTemplateBundle, LightingMode } from '../../../../types/lighting';
import type { PostProcessState } from '../effecteditor/types';
import type { Pins } from '../pins';
import type { DeviceStack } from './deviceStacks';

/** Everything the Lighting page's undo history records beyond layouts and power. */
export interface LookSnapshot {
  mode: LightingMode;
  activeEffect: string;
  templates: Record<string, EffectTemplateBundle>;
  globalColor: string;
  pins: Pins;
  stacks: DeviceStack[];
  screenPP: PostProcessState;
  mediaPP: PostProcessState;
  /** Master brightness percent; null while it has not loaded. */
  brightness: number | null;
}

export interface LookDiff {
  /** Pins to write, one group per distinct target pin (null unpins). */
  pinGroups: { ids: string[]; pin: Pin | null }[];
  stacks: boolean;
  screenPP: boolean;
  mediaPP: boolean;
  /** Effect keys whose template bundle differs. */
  templateKeys: string[];
  /** The running mode, effect or flat color differs, or the running effect's own preset does. */
  running: boolean;
  brightness: boolean;
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** What has to be written to take `current` to `target`; an unchanged part is left alone. */
export function diffLook(current: LookSnapshot, target: LookSnapshot): LookDiff {
  const groups = new Map<string, { ids: string[]; pin: Pin | null }>();
  for (const id of new Set([...Object.keys(current.pins), ...Object.keys(target.pins)])) {
    const want = target.pins[id] ?? null;
    if (same(current.pins[id] ?? null, want)) continue;
    const key = JSON.stringify(want);
    const group = groups.get(key);
    if (group) group.ids.push(id); else groups.set(key, { ids: [id], pin: want });
  }
  const templateKeys = [...new Set([...Object.keys(current.templates), ...Object.keys(target.templates)])]
    .filter(k => !same(current.templates[k], target.templates[k]));
  const runningKey = target.activeEffect;
  const modeRuns = target.mode === 'animate' || target.mode === 'static';
  return {
    pinGroups: [...groups.values()],
    stacks: !same(current.stacks, target.stacks),
    screenPP: !same(current.screenPP, target.screenPP),
    mediaPP: !same(current.mediaPP, target.mediaPP),
    templateKeys,
    running: current.mode !== target.mode
      || current.activeEffect !== target.activeEffect
      || current.globalColor !== target.globalColor
      || (modeRuns && templateKeys.includes(runningKey)),
    brightness: current.brightness !== null && target.brightness !== null && current.brightness !== target.brightness,
  };
}

/** `current` with only the bundles named by `keys` taken from `target`, so an edit made elsewhere to another effect survives. */
export function mergeTemplateKeys(
  current: Record<string, EffectTemplateBundle>,
  target: Record<string, EffectTemplateBundle>,
  keys: readonly string[],
): Record<string, EffectTemplateBundle> {
  const next = { ...current };
  for (const k of keys) {
    if (k in target) next[k] = target[k]; else delete next[k];
  }
  return next;
}
