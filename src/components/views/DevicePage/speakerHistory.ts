import type { SpeakerRoom, SpeakerState } from '../../../api/logitechSpeaker';

/** Everything the page tracks of the speaker. History entries hold only the parts an edit touched; see `SpeakerHistoryEntry`. */
export interface SpeakerHistorySnapshot {
  eqEnabled: boolean;
  bands: number[];
  /** Present only while the bands still equal that preset. */
  preset?: string;
  /** The user's own presets (not G HUB's), which create, rename and delete change. */
  userPresets: { name: string; bands: number[] }[];
  surroundEnabled: boolean;
  room: SpeakerRoom;
  /** System volume, 0 to 1. */
  volume?: number;
  /** 0 to 100. */
  subwooferLevel?: number;
  /** Linear gain per channel. */
  channelGains: number[];
}

/** The parts of a snapshot that are plain fields (everything but the user presets, which entries hold by name). */
export type SpeakerField = Exclude<keyof SpeakerHistorySnapshot, 'userPresets' | 'channelGains'>;

/**
 * One undo entry: only the fields the edit touched, and for user presets only the names it touched
 * (their bands, or null when the preset did not exist). Restoring writes only these, so a volume, a
 * preset or a gain changed elsewhere since is never written over.
 */
export type SpeakerHistoryEntry = Partial<Omit<SpeakerHistorySnapshot, 'userPresets' | 'channelGains'>> & {
  presets?: Record<string, number[] | null>;
  /** Gain of each channel the edit touched, by channel index. */
  channels?: Record<number, number>;
};

export type SpeakerRestoreStep =
  | { kind: 'eq'; patch: { enabled?: boolean; bands?: number[]; preset?: string } }
  | { kind: 'surround'; patch: { enabled?: boolean; room?: SpeakerRoom } }
  | { kind: 'savePreset'; name: string; bands: number[] }
  | { kind: 'deletePreset'; name: string }
  | { kind: 'volume'; level: number }
  | { kind: 'subwoofer'; level: number }
  | { kind: 'channel'; index: number; gain: number };

export function speakerSnapshot(s: SpeakerState): SpeakerHistorySnapshot {
  return {
    eqEnabled: s.eqEnabled,
    bands: [...s.bands],
    preset: s.preset,
    userPresets: s.presets.filter(p => !p.builtIn).map(p => ({ name: p.name, bands: [...p.bands] })),
    surroundEnabled: s.surroundEnabled,
    room: s.room,
    volume: s.volume,
    subwooferLevel: s.subwooferLevel,
    channelGains: [...s.channelGains],
  };
}

/** The named fields and user presets of `full`, as an entry. A field named but undefined stays present, so restoring it clears it. */
export function pickEntry(
  full: SpeakerHistorySnapshot,
  fields: readonly SpeakerField[],
  presetNames: readonly string[] = [],
  channelIndexes: readonly number[] = [],
): SpeakerHistoryEntry {
  const entry: Record<string, unknown> = {};
  for (const f of fields) {
    const v = full[f];
    entry[f] = Array.isArray(v) ? [...v] : v;
  }
  if (presetNames.length > 0) {
    const presets: Record<string, number[] | null> = {};
    for (const n of presetNames) presets[n] = full.userPresets.find(p => p.name === n)?.bands.slice() ?? null;
    entry.presets = presets;
  }
  if (channelIndexes.length > 0) entry.channels = Object.fromEntries(channelIndexes.map(i => [i, full.channelGains[i]]));
  return entry as SpeakerHistoryEntry;
}

/** The fields and preset names an entry holds, to capture the same parts again. */
export function entryParts(entry: SpeakerHistoryEntry): { fields: SpeakerField[]; presetNames: string[]; channelIndexes: number[] } {
  return {
    fields: Object.keys(entry).filter(k => k !== 'presets' && k !== 'channels') as SpeakerField[],
    presetNames: Object.keys(entry.presets ?? {}),
    channelIndexes: Object.keys(entry.channels ?? {}).map(Number),
  };
}

/** `full` with the entry's parts laid over it. */
export function applyEntry(full: SpeakerHistorySnapshot, entry: SpeakerHistoryEntry): SpeakerHistorySnapshot {
  const { presets, channels, ...fields } = entry;
  const next: SpeakerHistorySnapshot = { ...full, ...fields };
  if (channels) next.channelGains = full.channelGains.map((g, i) => channels[i] ?? g);
  if (presets) {
    const kept = full.userPresets.filter(p => !(p.name in presets));
    const added = Object.entries(presets).flatMap(([name, bands]) => (bands ? [{ name, bands: [...bands] }] : []));
    next.userPresets = [...kept, ...added];
  }
  return next;
}

const sameBands = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The writes that take `current` to `target`, both entries over the same parts, only for what differs and
 * only for what `target` holds. Preset saves go first, since the curve may be restored through one, and
 * deletes last. The service matches preset names without case, so a delete of a name a save just
 * replaced (a case-only rename) is skipped. Advanced EQ goes on before the curve and off after it.
 */
export function speakerRestoreSteps(
  current: SpeakerHistoryEntry,
  target: SpeakerHistoryEntry,
  /** Every preset name the speaker will hold once the preset steps ran. */
  presetNames: readonly string[],
): SpeakerRestoreStep[] {
  const steps: SpeakerRestoreStep[] = [];
  const saved = new Set<string>();
  for (const [name, bands] of Object.entries(target.presets ?? {})) {
    const have = current.presets?.[name] ?? null;
    if (bands && (!have || !sameBands(have, bands))) {
      steps.push({ kind: 'savePreset', name, bands: [...bands] });
      saved.add(name.toLowerCase());
    }
  }
  for (const [name, bands] of Object.entries(target.presets ?? {})) {
    if (!bands && current.presets?.[name] && !saved.has(name.toLowerCase())) steps.push({ kind: 'deletePreset', name });
  }
  const eqToggled = target.eqEnabled !== undefined && current.eqEnabled !== target.eqEnabled;
  if (eqToggled && target.eqEnabled) steps.push({ kind: 'eq', patch: { enabled: true } });
  if (target.bands && !(current.bands && sameBands(current.bands, target.bands))) {
    const preset = target.preset !== undefined && presetNames.includes(target.preset) ? target.preset : undefined;
    steps.push({ kind: 'eq', patch: preset !== undefined ? { preset } : { bands: [...target.bands] } });
  }
  if (eqToggled && !target.eqEnabled) steps.push({ kind: 'eq', patch: { enabled: false } });
  const surround: { enabled?: boolean; room?: SpeakerRoom } = {};
  if (target.surroundEnabled !== undefined && current.surroundEnabled !== target.surroundEnabled) surround.enabled = target.surroundEnabled;
  if (target.room !== undefined && current.room !== target.room) surround.room = target.room;
  if (Object.keys(surround).length > 0) steps.push({ kind: 'surround', patch: surround });
  if (target.volume !== undefined && current.volume !== target.volume) steps.push({ kind: 'volume', level: target.volume });
  if (target.subwooferLevel !== undefined && current.subwooferLevel !== target.subwooferLevel) steps.push({ kind: 'subwoofer', level: target.subwooferLevel });
  for (const [i, gain] of Object.entries(target.channels ?? {})) {
    if (current.channels?.[Number(i)] !== gain) steps.push({ kind: 'channel', index: Number(i), gain });
  }
  return steps;
}
