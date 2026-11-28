// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { EffectTemplateBundle } from '../../../../types/lighting';
import { diffLook, mergeTemplateKeys, type LookSnapshot } from './lookHistory';

const bundle = (intensity: number): EffectTemplateBundle => ({
  selected: 0,
  slots: [{ speed: 1, intensity, hue: 0, colorize: 0, saturation: 1, contrast: 1, params: {}, sensors: [] }],
});

const pp = { hue: 0, colorize: 0, saturation: 1, contrast: 1 };
const look = (over: Partial<LookSnapshot> = {}): LookSnapshot => ({
  mode: 'animate',
  activeEffect: 'fire',
  templates: { fire: bundle(1), rainbow: bundle(1) },
  globalColor: '',
  pins: {},
  stacks: [],
  screenPP: pp,
  mediaPP: pp,
  brightness: 80,
  ...over,
});

describe('diffLook', () => {
  it('reports nothing for equal looks', () => {
    const d = diffLook(look(), look());
    expect(d).toEqual({ pinGroups: [], stacks: false, screenPP: false, mediaPP: false, templateKeys: [], running: false, brightness: false });
  });

  it('groups pins by target and unpins ids the target lacks', () => {
    const current = look({ pins: { a: { kind: 'mirror' }, b: { kind: 'media' }, c: { kind: 'media' } } });
    const target = look({ pins: { a: { kind: 'mirror' }, b: { kind: 'mirror' }, c: { kind: 'mirror' } } });
    expect(diffLook(current, target).pinGroups).toEqual([{ ids: ['b', 'c'], pin: { kind: 'mirror' } }]);
    expect(diffLook(look({ pins: { a: { kind: 'mirror' } } }), look()).pinGroups).toEqual([{ ids: ['a'], pin: null }]);
  });

  it('flags a running restart only when the running effect itself changed', () => {
    const edited = look({ templates: { fire: bundle(0.4), rainbow: bundle(1) } });
    expect(diffLook(edited, look()).running).toBe(true);
    const otherEdited = look({ templates: { fire: bundle(1), rainbow: bundle(0.4) } });
    const d = diffLook(otherEdited, look());
    expect(d.templateKeys).toEqual(['rainbow']);
    expect(d.running).toBe(false);
  });

  it('flags a mode or flat color change, and ignores an unloaded brightness', () => {
    expect(diffLook(look({ mode: 'static' }), look()).running).toBe(true);
    expect(diffLook(look({ globalColor: '#ff0000' }), look()).running).toBe(true);
    expect(diffLook(look({ brightness: null }), look()).brightness).toBe(false);
    expect(diffLook(look({ brightness: 20 }), look()).brightness).toBe(true);
  });
});

describe('mergeTemplateKeys', () => {
  it('takes only the named bundles from the target and keeps edits made elsewhere', () => {
    const current = { fire: bundle(0.4), rainbow: bundle(0.2) };
    const target = { fire: bundle(1), rainbow: bundle(1) };
    expect(mergeTemplateKeys(current, target, ['fire'])).toEqual({ fire: bundle(1), rainbow: bundle(0.2) });
  });
});
