// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { SpeakerState } from '../../../api/logitechSpeaker';
import { speakerRestoreSteps, speakerSnapshot, type SpeakerHistorySnapshot } from './speakerHistory';

const snap = (over: Partial<SpeakerHistorySnapshot> = {}): SpeakerHistorySnapshot => ({
  eqEnabled: true, bands: [0, 0, 0], userPresets: [], surroundEnabled: false, room: 'gaming', channelGains: [1, 1], ...over,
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
    const state = { eqEnabled: true, bands: [1, 2], presets: [], surroundEnabled: false, room: 'gaming', channelGains: [1] } as unknown as SpeakerState;
    const s = speakerSnapshot(state);
    state.bands[0] = 9;
    expect(s.bands).toEqual([1, 2]);
  });
});

describe('levels, channels and user presets', () => {
  it('restores only the levels and channel gains that differ', () => {
    const current = snap({ volume: 0.2, subwooferLevel: 40, channelGains: [1, 1.5] });
    const target = snap({ volume: 0.6, subwooferLevel: 40, channelGains: [1, 1] });
    expect(speakerRestoreSteps(current, target, [])).toEqual([
      { kind: 'volume', level: 0.6 },
      { kind: 'channel', index: 1, gain: 1 },
    ]);
  });

  it('undoing a create deletes the preset; undoing a delete saves it back before it is selected', () => {
    const mine = { name: 'Mine', bands: [1, 1, 1] };
    expect(speakerRestoreSteps(snap({ userPresets: [mine], preset: 'Mine', bands: [1, 1, 1] }), snap(), ['Flat'])).toEqual([
      { kind: 'deletePreset', name: 'Mine' },
      { kind: 'eq', patch: { bands: [0, 0, 0] } },
    ]);
    expect(speakerRestoreSteps(snap(), snap({ userPresets: [mine], preset: 'Mine', bands: [1, 1, 1] }), ['Mine'])).toEqual([
      { kind: 'savePreset', name: 'Mine', bands: [1, 1, 1] },
      { kind: 'eq', patch: { preset: 'Mine' } },
    ]);
  });

  it('a rename is undone by saving the old name and deleting the new; a case-only rename never deletes', () => {
    const old = { name: 'Mine', bands: [1, 1, 1] };
    expect(speakerRestoreSteps(snap({ userPresets: [{ name: 'Yours', bands: [1, 1, 1] }] }), snap({ userPresets: [old] }), [])).toEqual([
      { kind: 'savePreset', name: 'Mine', bands: [1, 1, 1] },
      { kind: 'deletePreset', name: 'Yours' },
    ]);
    expect(speakerRestoreSteps(snap({ userPresets: [{ name: 'MINE', bands: [1, 1, 1] }] }), snap({ userPresets: [old] }), [])).toEqual([
      { kind: 'savePreset', name: 'Mine', bands: [1, 1, 1] },
    ]);
  });
});
