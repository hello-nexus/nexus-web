import { describe, expect, it } from 'vitest';
import { CODE_COLOR_MAX, CODE_LABEL_MAX, CODE_PARAM_MAX, CODE_VALUE_LIMIT, isCodeKind, parseCodeRecipe } from './codeRecipe';

const good = () => ({
  v: 1, kind: 'code', speed: 50, hue: 0, saturation: 1, contrast: 1,
  params: [{ name: 'u_aHue', label: 'Color A', min: 0, max: 1, def: 0.5 }],
});

describe('parseCodeRecipe', () => {
  it('accepts a well-formed recipe and returns it unchanged', () => {
    expect(parseCodeRecipe(good())).toEqual(good());
    expect(isCodeKind(good())).toBe(true);
  });

  it('drops unknown fields, including any blocks', () => {
    const parsed = parseCodeRecipe({ ...good(), blocks: [{ type: 'plasma' }], extra: 1 });
    expect(parsed).toEqual(good());
    expect(parsed).not.toHaveProperty('blocks');
  });

  it('rejects recipes that are not the code kind or are malformed', () => {
    const bad: unknown[] = [
      null, 'x', 3, [], {}, { ...good(), v: 2 }, { ...good(), kind: 'studio' }, { ...good(), params: 'x' },
      { ...good(), params: {} }, { ...good(), speed: '50' }, { ...good(), hue: NaN }, { ...good(), contrast: Infinity },
      { ...good(), params: [null] }, { ...good(), params: ['u_a'] },
    ];
    for (const r of bad) expect(parseCodeRecipe(r), JSON.stringify(r)).toBeNull();
  });

  it('requires a u_ identifier name that is not a header uniform and is not repeated', () => {
    const withName = (name: unknown) => ({ ...good(), params: [{ ...good().params[0], name }] });
    for (const name of ['aHue', 'U_a', 'u_', 'u_1a', 'u_a b', 'u_a;', 'u_a-b', 'u_é', 7, null, `u_${'a'.repeat(33)}`,
      'u_time', 'u_resolution', 'u_speed', 'u_hue', 'u_colorize', 'u_saturation', 'u_contrast']) {
      expect(parseCodeRecipe(withName(name)), String(name)).toBeNull();
    }
    expect(parseCodeRecipe(withName('u_a_B2'))).not.toBeNull();
    const dup = { ...good(), params: [good().params[0], good().params[0]] };
    expect(parseCodeRecipe(dup)).toBeNull();
  });

  it('bounds the number of params', () => {
    const many = (n: number) => ({ ...good(), params: Array.from({ length: n }, (_, i) => ({ name: `u_p${i}`, label: 'p', min: 0, max: 1, def: 0 })) });
    expect(parseCodeRecipe(many(CODE_PARAM_MAX))?.params).toHaveLength(CODE_PARAM_MAX);
    expect(parseCodeRecipe(many(CODE_PARAM_MAX + 1))).toBeNull();
  });

  describe('color pickers', () => {
    const glow = { name: 'u_glow', label: 'Glow', hue: 0.33, sat: 1, val: 0.8 };
    const withColors = (colors: unknown, params: unknown[] = []) => parseCodeRecipe({ ...good(), params, colors });

    it('keeps well-formed colors, and leaves the field out when there are none', () => {
      expect(withColors([glow])?.colors).toEqual([glow]);
      expect(withColors([])).not.toHaveProperty('colors');
    });

    it('clamps the parts to 0..1 and falls back to the name for a label', () => {
      expect(withColors([{ ...glow, hue: -3, sat: 7, label: ' ' }])?.colors).toEqual([{ ...glow, hue: 0, sat: 1, label: 'glow' }]);
    });

    it('rejects malformed, repeated and clashing colors', () => {
      const bad: unknown[] = ['x', {}, null, [null], [{ ...glow, hue: '0' }], [{ ...glow, val: NaN }], [{ ...glow, name: 'glow' }],
        [{ ...glow, name: 'u_a;' }], [{ ...glow, name: `u_${'a'.repeat(30)}` }], [glow, glow]];
      for (const c of bad) expect(withColors(c), JSON.stringify(c)).toBeNull();
      expect(withColors([glow], [{ name: 'u_glowSat', label: 's', min: 0, max: 1, def: 0 }])).toBeNull();
    });

    it('bounds colors alone and together with the sliders', () => {
      const colors = (n: number) => Array.from({ length: n }, (_, i) => ({ ...glow, name: `u_c${i}` }));
      const params = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `u_p${i}`, label: 'p', min: 0, max: 1, def: 0 }));
      expect(withColors(colors(CODE_COLOR_MAX), params(CODE_PARAM_MAX - CODE_COLOR_MAX))).not.toBeNull();
      expect(withColors(colors(CODE_COLOR_MAX + 1))).toBeNull();
      expect(withColors(colors(CODE_COLOR_MAX), params(CODE_PARAM_MAX - CODE_COLOR_MAX + 1))).toBeNull();
    });
  });

  it('clamps min, max and def, and rejects a range with no width or a non-number', () => {
    const one = (p: Record<string, unknown>) => parseCodeRecipe({ ...good(), params: [{ ...good().params[0], ...p }] });
    expect(one({ min: -1e9, max: 1e9, def: 1e12 })?.params[0]).toMatchObject({ min: -CODE_VALUE_LIMIT, max: CODE_VALUE_LIMIT, def: CODE_VALUE_LIMIT });
    expect(one({ def: -4 })?.params[0].def).toBe(0);
    expect(one({ def: 9 })?.params[0].def).toBe(1);
    for (const p of [{ min: 1, max: 1 }, { min: 2, max: 1 }, { min: '0' }, { max: null }, { def: NaN }, { min: Infinity }]) {
      expect(one(p), JSON.stringify(p)).toBeNull();
    }
  });

  it('trims a label, caps it, and falls back to the name without its prefix', () => {
    const label = (l: unknown) => parseCodeRecipe({ ...good(), params: [{ ...good().params[0], label: l }] })?.params[0].label;
    expect(label('  Width ')).toBe('Width');
    expect(label('x'.repeat(CODE_LABEL_MAX + 20))).toHaveLength(CODE_LABEL_MAX);
    expect(label('')).toBe('aHue');
    expect(label(5)).toBe('aHue');
  });

  it('clamps the base adjustments to the Studio ranges', () => {
    const r = parseCodeRecipe({ ...good(), speed: 900, hue: 5, saturation: -1, contrast: 40 });
    expect(r).toMatchObject({ speed: 100, hue: 1, saturation: 0, contrast: 2 });
  });
});
