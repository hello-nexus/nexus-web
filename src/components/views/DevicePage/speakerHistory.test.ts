// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { SpeakerState } from '../../../api/logitechSpeaker';
import { speakerRestoreSteps, speakerSnapshot, type SpeakerHistorySnapshot } from './speakerHistory';

const snap = (over: Partial<SpeakerHistorySnapshot> = {}): SpeakerHistorySnapshot => ({
  eqEnabled: true, bands: [0, 0, 0], surroundEnabled: false, room: 'gaming', ...over,
});

describe('speakerRestoreSteps', () => {
  it('writes nothing when nothing differs', () => {
    expect(speakerRestoreSteps(snap(), snap(), [])).toEqual([]);
  });

  it('restores a changed curve through its preset while it exists, else through the bands', () => {
    const target = snap({ bands: [3, 2, 1], preset: 'Bass' });
    expect(speakerRestoreSteps(snap(), target, ['Bass'])).toEqual([{ kind: 'eq', patch: { preset: 'Bass' } }]);
    expect(speakerRestoreSteps(snap(), target, [])).toEqual([{ kind: 'eq', patch: { bands: [3, 2, 1] } }]);
    expect(speakerRestoreSteps(snap(), snap({ bands: [1, 1, 1] }), ['Bass'])).toEqual([{ kind: 'eq', patch: { bands: [1, 1, 1] } }]);
  });

  it('turns Advanced EQ on before the curve and off after it', () => {
    const on = speakerRestoreSteps(snap({ eqEnabled: false }), snap({ bands: [1, 1, 1] }), []);
    expect(on).toEqual([{ kind: 'eq', patch: { enabled: true } }, { kind: 'eq', patch: { bands: [1, 1, 1] } }]);
    const off = speakerRestoreSteps(snap({ bands: [1, 1, 1] }), snap({ eqEnabled: false }), []);
    expect(off).toEqual([{ kind: 'eq', patch: { bands: [0, 0, 0] } }, { kind: 'eq', patch: { enabled: false } }]);
  });

  it('restores only the surround fields that changed', () => {
    expect(speakerRestoreSteps(snap(), snap({ surroundEnabled: true }), [])).toEqual([{ kind: 'surround', patch: { enabled: true } }]);
    expect(speakerRestoreSteps(snap(), snap({ room: 'movie' }), [])).toEqual([{ kind: 'surround', patch: { room: 'movie' } }]);
  });
});

describe('speakerSnapshot', () => {
  it('copies the bands so a later edit cannot reach the entry', () => {
    const state = { eqEnabled: true, bands: [1, 2], surroundEnabled: false, room: 'gaming' } as SpeakerState;
    const s = speakerSnapshot(state);
    state.bands[0] = 9;
    expect(s.bands).toEqual([1, 2]);
  });
});
