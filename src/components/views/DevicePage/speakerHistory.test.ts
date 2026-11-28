// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { SpeakerState } from '../../../api/logitechSpeaker';
import { applyEntry, entryParts, pickEntry, speakerRestoreSteps, speakerSnapshot, type SpeakerHistorySnapshot } from './speakerHistory';

const full = (over: Partial<SpeakerHistorySnapshot> = {}): SpeakerHistorySnapshot => ({
  eqEnabled: true, bands: [0, 0, 0], userPresets: [], surroundEnabled: false, room: 'gaming', volume: 0.5, subwooferLevel: 50, channelGains: [1, 1, 1], ...over,
});

describe('pickEntry and entryParts', () => {
  it('holds only the named fields, presets and channels', () => {
    const e = pickEntry(full({ userPresets: [{ name: 'Mine', bands: [1, 1, 1] }] }), ['bands'], ['Mine', 'New'], [1]);
    expect(e).toEqual({ bands: [0, 0, 0], presets: { Mine: [1, 1, 1], New: null }, channels: { 1: 1 } });
    expect(entryParts(e)).toEqual({ fields: ['bands'], presetNames: ['Mine', 'New'], channelIndexes: [1] });
  });

  it('keeps a named field that is undefined, so restoring it clears it', () => {
    const e = pickEntry(full({ preset: undefined }), ['preset']);
    expect('preset' in e).toBe(true);
  });

  it('copies arrays so a later edit cannot reach the entry', () => {
    const f = full();
    const e = pickEntry(f, ['bands']);
    f.bands[0] = 9;
    expect(e.bands).toEqual([0, 0, 0]);
  });
});

describe('applyEntry', () => {
  it('lays only the entry over the snapshot', () => {
    const next = applyEntry(full({ userPresets: [{ name: 'Keep', bands: [2, 2, 2] }, { name: 'Gone', bands: [1, 1, 1] }] }), {
      volume: 0.1, presets: { Gone: null, Fresh: [3, 3, 3] }, channels: { 2: 1.5 },
    });
    expect(next.volume).toBe(0.1);
    expect(next.userPresets.map(p => p.name).sort()).toEqual(['Fresh', 'Keep']);
    expect(next.channelGains).toEqual([1, 1, 1.5]);
    expect(next.bands).toEqual([0, 0, 0]);
  });
});

describe('speakerRestoreSteps', () => {
  it('writes nothing when nothing differs', () => {
    expect(speakerRestoreSteps({ bands: [0, 0, 0], volume: 0.5 }, { bands: [0, 0, 0], volume: 0.5 }, [])).toEqual([]);
  });

  it('restores only what the entry holds: a band undo leaves volume, subwoofer and channels alone', () => {
    const steps = speakerRestoreSteps({ bands: [1, 0, 0] }, { bands: [0, 0, 0] }, []);
    expect(steps).toEqual([{ kind: 'eq', patch: { bands: [0, 0, 0] } }]);
  });

  it('restores the curve through its preset while it exists, else through the bands', () => {
    const target = { bands: [3, 2, 1], preset: 'Bass' };
    expect(speakerRestoreSteps({ bands: [0, 0, 0] }, target, ['Bass'])).toEqual([{ kind: 'eq', patch: { preset: 'Bass' } }]);
    expect(speakerRestoreSteps({ bands: [0, 0, 0] }, target, [])).toEqual([{ kind: 'eq', patch: { bands: [3, 2, 1] } }]);
  });

  it('turns Advanced EQ on before the curve and off after it', () => {
    expect(speakerRestoreSteps({ eqEnabled: false, bands: [0, 0, 0] }, { eqEnabled: true, bands: [1, 1, 1] }, [])).toEqual([
      { kind: 'eq', patch: { enabled: true } }, { kind: 'eq', patch: { bands: [1, 1, 1] } },
    ]);
    expect(speakerRestoreSteps({ eqEnabled: true, bands: [1, 1, 1] }, { eqEnabled: false, bands: [0, 0, 0] }, [])).toEqual([
      { kind: 'eq', patch: { bands: [0, 0, 0] } }, { kind: 'eq', patch: { enabled: false } },
    ]);
  });

  it('restores only the surround fields that differ, and levels and channels it holds', () => {
    expect(speakerRestoreSteps({ surroundEnabled: false, room: 'gaming' }, { surroundEnabled: true, room: 'gaming' }, [])).toEqual([{ kind: 'surround', patch: { enabled: true } }]);
    expect(speakerRestoreSteps({ volume: 0.2, channels: { 1: 1.5 } }, { volume: 0.6, channels: { 1: 1 } }, [])).toEqual([
      { kind: 'volume', level: 0.6 }, { kind: 'channel', index: 1, gain: 1 },
    ]);
  });

  it('touches only the presets named: undoing an unrelated edit keeps a preset created elsewhere', () => {
    expect(speakerRestoreSteps({ bands: [1, 0, 0] }, { bands: [0, 0, 0] }, ['Made elsewhere'])).toEqual([{ kind: 'eq', patch: { bands: [0, 0, 0] } }]);
  });

  it('undoing a create deletes only that preset; undoing a delete saves it back before it is selected', () => {
    expect(speakerRestoreSteps({ presets: { Mine: [1, 1, 1] } }, { presets: { Mine: null } }, [])).toEqual([{ kind: 'deletePreset', name: 'Mine' }]);
    expect(speakerRestoreSteps({ presets: { Mine: null }, bands: [0, 0, 0] }, { presets: { Mine: [1, 1, 1] }, bands: [1, 1, 1], preset: 'Mine' }, ['Mine'])).toEqual([
      { kind: 'savePreset', name: 'Mine', bands: [1, 1, 1] },
      { kind: 'eq', patch: { preset: 'Mine' } },
    ]);
  });

  it('a rename is undone by saving the old name and deleting the new; a case-only rename never deletes', () => {
    const old = [1, 1, 1];
    expect(speakerRestoreSteps({ presets: { Mine: null, Yours: old } }, { presets: { Mine: old, Yours: null } }, [])).toEqual([
      { kind: 'savePreset', name: 'Mine', bands: old },
      { kind: 'deletePreset', name: 'Yours' },
    ]);
    expect(speakerRestoreSteps({ presets: { Mine: null, MINE: old } }, { presets: { Mine: old, MINE: null } }, [])).toEqual([
      { kind: 'savePreset', name: 'Mine', bands: old },
    ]);
  });
});

describe('speakerSnapshot', () => {
  it('copies bands and gains so a later edit cannot reach the snapshot', () => {
    const state = { eqEnabled: true, bands: [1, 2], presets: [], surroundEnabled: false, room: 'gaming', channelGains: [1] } as unknown as SpeakerState;
    const s = speakerSnapshot(state);
    state.bands[0] = 9;
    expect(s.bands).toEqual([1, 2]);
  });
});
