// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { EffectTemplateBundle } from '../../../../types/lighting';
import { captureParts, diffParts, isEmptyParts, mergeTemplateKeys, touchOf, type LookSources } from './lookHistory';

const bundle = (intensity: number): EffectTemplateBundle => ({
  selected: 0,
  slots: [{ speed: 1, intensity, hue: 0, colorize: 0, saturation: 1, contrast: 1, params: {}, sensors: [] }],
});
const pp = { hue: 0, colorize: 0, saturation: 1, contrast: 1 };
const sources = (over: Partial<LookSources> = {}): LookSources => ({
  running: { mode: 'animate', activeEffect: 'fire', globalColor: '', reversed: false },
  templates: { fire: bundle(1), rainbow: bundle(1) },
  templatesLoaded: true,
  pins: { a: { kind: 'mirror' }, b: { kind: 'media' } },
  pinsLoaded: true,
  stacks: [],
  stacksLoaded: true,
  screenPP: pp,
  mediaPP: pp,
  brightness: 80,
  tuningOf: id => (id === 'a' ? { red: 1, green: 1, blue: 1, temperature: 0, saturation: 1, colorOrder: 'RGB', brightness: 100 } as never : null),
  nameOf: id => (id === 'a' ? '' : null),
  ...over,
});

describe('captureParts', () => {
  it('captures only what the edit touches, and only the named ids and keys', () => {
    const parts = captureParts({ templateKeys: ['fire'], pinIds: ['a', 'c'] }, sources());
    expect(Object.keys(parts).sort()).toEqual(['pins', 'templates']);
    expect(Object.keys(parts.templates!)).toEqual(['fire']);
    expect(parts.pins).toEqual({ a: { kind: 'mirror' }, c: null });
  });

  it('leaves out a part that had not loaded, so a restore can never wipe it', () => {
    const parts = captureParts(
      { running: true, templateKeys: ['fire'], pinIds: ['a'], stacks: true, brightness: true },
      sources({ templatesLoaded: false, pinsLoaded: false, stacksLoaded: false, brightness: null }),
    );
    expect(Object.keys(parts)).toEqual(['running']);
    expect(isEmptyParts(captureParts({ pinIds: ['a'] }, sources({ pinsLoaded: false })))).toBe(true);
  });

  it('skips a template key with no bundle, and touchOf captures the same parts again', () => {
    expect(captureParts({ templateKeys: ['nope'] }, sources()).templates).toBeUndefined();
    const parts = captureParts({ running: true, templateKeys: ['fire'], pinIds: ['a'], screenPP: true }, sources());
    expect(touchOf(parts)).toMatchObject({ running: true, templateKeys: ['fire'], pinIds: ['a'], screenPP: true, mediaPP: false });
  });
});

describe('diffParts', () => {
  it('reports nothing for equal parts', () => {
    const a = captureParts({ running: true, templateKeys: ['fire'], pinIds: ['a'], brightness: true }, sources());
    expect(diffParts(a, a)).toEqual({ pinGroups: [], stacks: false, screenPP: false, mediaPP: false, templateKeys: [], running: false, brightness: false, adjustGroups: [], renames: [] });
  });

  it('groups pin writes by target, and unpins an id the target did not wear', () => {
    const current = captureParts({ pinIds: ['a', 'b', 'c'] }, sources({ pins: { a: { kind: 'media' }, b: { kind: 'media' }, c: { kind: 'media' } } }));
    const target = captureParts({ pinIds: ['a', 'b', 'c'] }, sources({ pins: { a: { kind: 'mirror' }, b: { kind: 'mirror' } } }));
    expect(diffParts(current, target).pinGroups).toEqual([
      { ids: ['a', 'b'], pin: { kind: 'mirror' } },
      { ids: ['c'], pin: null },
    ]);
  });

  it('restores only the keys it holds: an edit to another effect is never written over', () => {
    const target = captureParts({ templateKeys: ['fire'] }, sources());
    const current = captureParts({ templateKeys: ['fire'] }, sources({ templates: { fire: bundle(0.4), rainbow: bundle(0.2) } }));
    const d = diffParts(current, target);
    expect(d.templateKeys).toEqual(['fire']);
    const merged = mergeTemplateKeys({ fire: bundle(0.4), rainbow: bundle(0.2), added: bundle(0.9) }, target.templates!, d.templateKeys);
    expect(merged).toEqual({ fire: bundle(1), rainbow: bundle(0.2), added: bundle(0.9) });
  });

  it('flags a running, post-process or brightness change only when that part is held', () => {
    const target = captureParts({ running: true, brightness: true }, sources());
    const current = captureParts({ running: true, brightness: true }, sources({ running: { mode: 'static', activeEffect: 'checker', globalColor: '#f00', reversed: false }, brightness: 20 }));
    const d = diffParts(current, target);
    expect(d.running).toBe(true);
    expect(d.brightness).toBe(true);
    expect(d.screenPP).toBe(false);
  });
});

describe('reverse, tuning and names', () => {
  it('a change of the reverse switch alone is a running change', () => {
    const target = captureParts({ running: true }, sources());
    const current = captureParts({ running: true }, sources({ running: { mode: 'animate', activeEffect: 'fire', globalColor: '', reversed: true } }));
    expect(diffParts(current, target).running).toBe(true);
  });

  it('captures tuning and names only for loaded cards, and diffs them per device', () => {
    const parts = captureParts({ adjustIds: ['a', 'zz'], nameIds: ['a', 'zz'] }, sources());
    expect(Object.keys(parts.adjusts!)).toEqual(['a']);
    expect(parts.names).toEqual({ a: '' });
    const dimmer = { ...parts, adjusts: { a: { ...parts.adjusts!.a, brightness: 30 } }, names: { a: 'Mine' } };
    const d = diffParts(dimmer, parts);
    expect(d.adjustGroups).toEqual([{ ids: ['a'], tuning: parts.adjusts!.a }]);
    expect(d.renames).toEqual([{ id: 'a', name: '' }]);
    expect(diffParts(parts, parts)).toMatchObject({ adjustGroups: [], renames: [] });
    expect(touchOf(parts)).toMatchObject({ adjustIds: ['a'], nameIds: ['a'] });
  });
});
