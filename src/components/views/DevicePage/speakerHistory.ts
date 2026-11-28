import type { SpeakerRoom, SpeakerState } from '../../../api/logitechSpeaker';

/** What the speaker page's undo history records: the equalizer and the surround switches. */
export interface SpeakerHistorySnapshot {
  eqEnabled: boolean;
  bands: number[];
  /** Present only while the bands still equal that preset. */
  preset?: string;
  surroundEnabled: boolean;
  room: SpeakerRoom;
}

export type SpeakerRestoreStep =
  | { kind: 'eq'; patch: { enabled?: boolean; bands?: number[]; preset?: string } }
  | { kind: 'surround'; patch: { enabled?: boolean; room?: SpeakerRoom } };

export function speakerSnapshot(s: SpeakerState): SpeakerHistorySnapshot {
  return { eqEnabled: s.eqEnabled, bands: [...s.bands], preset: s.preset, surroundEnabled: s.surroundEnabled, room: s.room };
}

const sameBands = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The writes that take `current` to `target`, only for what differs. The curve is restored
 * through its preset when that preset still exists, so the service names it again; otherwise
 * through the bands. Advanced EQ goes on before the curve and off after it.
 */
export function speakerRestoreSteps(
  current: SpeakerHistorySnapshot,
  target: SpeakerHistorySnapshot,
  presetNames: readonly string[],
): SpeakerRestoreStep[] {
  const steps: SpeakerRestoreStep[] = [];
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
  return steps;
}
