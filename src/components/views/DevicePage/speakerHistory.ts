import type { SpeakerRoom, SpeakerState } from '../../../api/logitechSpeaker';

/** What the speaker page's undo history records: the equalizer, the user presets, the surround switches and the levels. */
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

const sameBands = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The writes that take `current` to `target`, only for what differs. User presets go first, since the
 * curve may be restored through one. The curve goes through its preset when that preset exists, so the
 * service names it again; otherwise through the bands. Advanced EQ goes on before the curve and off after it.
 * The service matches preset names without case, so a case-only rename is a save, never a delete.
 */
export function speakerRestoreSteps(
  current: SpeakerHistorySnapshot,
  target: SpeakerHistorySnapshot,
  /** Every preset name the speaker will hold once the preset steps ran: G HUB's own plus `target.userPresets`. */
  presetNames: readonly string[],
): SpeakerRestoreStep[] {
  const steps: SpeakerRestoreStep[] = [];
  const targetNames = new Set(target.userPresets.map(p => p.name.toLowerCase()));
  for (const p of target.userPresets) {
    const have = current.userPresets.find(c => c.name === p.name);
    if (!have || !sameBands(have.bands, p.bands)) steps.push({ kind: 'savePreset', name: p.name, bands: [...p.bands] });
  }
  for (const p of current.userPresets) {
    if (!targetNames.has(p.name.toLowerCase())) steps.push({ kind: 'deletePreset', name: p.name });
  }
  const eqToggled = current.eqEnabled !== target.eqEnabled;
  if (eqToggled && target.eqEnabled) steps.push({ kind: 'eq', patch: { enabled: true } });
  const curveChanged = !sameBands(current.bands, target.bands);
  if (curveChanged) {
    const preset = target.preset !== undefined && presetNames.includes(target.preset) ? target.preset : undefined;
    steps.push({ kind: 'eq', patch: preset !== undefined ? { preset } : { bands: [...target.bands] } });
  }
  if (eqToggled && !target.eqEnabled) steps.push({ kind: 'eq', patch: { enabled: false } });
  const surround: { enabled?: boolean; room?: SpeakerRoom } = {};
  if (current.surroundEnabled !== target.surroundEnabled) surround.enabled = target.surroundEnabled;
  if (current.room !== target.room) surround.room = target.room;
  if (Object.keys(surround).length > 0) steps.push({ kind: 'surround', patch: surround });
  if (target.volume !== undefined && current.volume !== target.volume) steps.push({ kind: 'volume', level: target.volume });
  if (target.subwooferLevel !== undefined && current.subwooferLevel !== target.subwooferLevel) steps.push({ kind: 'subwoofer', level: target.subwooferLevel });
  target.channelGains.forEach((gain, index) => {
    if (current.channelGains[index] !== gain) steps.push({ kind: 'channel', index, gain });
  });
  return steps;
}
