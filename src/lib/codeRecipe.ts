/**
 * The recipe of an effect written as shader code (by Wingman) instead of built from Studio blocks.
 * It carries only the sliders, the color pickers and the base adjustments; the shader itself lives in the effect's frag.
 * Params come from model output, so every field is bounded here and the web stays the final validator.
 */

/** Sliders and color pickers together. */
export const CODE_PARAM_MAX = 8;
export const CODE_COLOR_MAX = 4;
export const CODE_LABEL_MAX = 40;
export const CODE_VALUE_LIMIT = 10000;
const NAME_RE = /^u_[A-Za-z][A-Za-z0-9_]{0,31}$/;
// Uniforms the standard header already declares; a slider may not shadow one.
const RESERVED = new Set(['u_resolution', 'u_time', 'u_speed', 'u_hue', 'u_colorize', 'u_saturation', 'u_contrast']);

export interface CodeParam {
  name: string;
  label: string;
  min: number;
  max: number;
  def: number;
}

/** One color picker: the shader's uniforms `name` + Hue, Sat and Val, each 0..1. */
export interface CodeColor {
  name: string;
  label: string;
  hue: number;
  sat: number;
  val: number;
}

export const codeColorUniforms = (name: string) => [`${name}Hue`, `${name}Sat`, `${name}Val`] as const;

export interface CodeRecipe {
  v: 1;
  kind: 'code';
  params: CodeParam[];
  /** Absent on an effect without color pickers. */
  colors?: CodeColor[];
  /** Wire units, same as a Studio recipe. */
  speed: number;
  hue: number;
  saturation: number;
  contrast: number;
}

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isObj = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o);
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Whether a parsed recipe object names the code kind (the shape check, not the validation). */
export const isCodeKind = (x: unknown): boolean => isObj(x) && x.kind === 'code';

const labelOf = (label: unknown, name: string) =>
  ((typeof label === 'string' ? label.trim() : '') || name.slice(2)).slice(0, CODE_LABEL_MAX);

function parseParam(p: unknown): CodeParam | null {
  if (!isObj(p) || typeof p.name !== 'string' || !NAME_RE.test(p.name) || RESERVED.has(p.name)) return null;
  if (![p.min, p.max, p.def].every(isNum)) return null;
  const min = clamp(p.min as number, -CODE_VALUE_LIMIT, CODE_VALUE_LIMIT);
  const max = clamp(p.max as number, -CODE_VALUE_LIMIT, CODE_VALUE_LIMIT);
  if (min >= max) return null;
  return { name: p.name, label: labelOf(p.label, p.name), min, max, def: clamp(p.def as number, min, max) };
}

function parseColor(c: unknown): CodeColor | null {
  if (!isObj(c) || typeof c.name !== 'string' || !codeColorUniforms(c.name).every(n => NAME_RE.test(n))) return null;
  if (![c.hue, c.sat, c.val].every(isNum)) return null;
  return {
    name: c.name,
    label: labelOf(c.label, c.name),
    hue: clamp(c.hue as number, 0, 1),
    sat: clamp(c.sat as number, 0, 1),
    val: clamp(c.val as number, 0, 1),
  };
}

/** The recipe normalized, or null when anything about it is malformed. */
export function parseCodeRecipe(x: unknown): CodeRecipe | null {
  if (!isObj(x) || x.v !== 1 || x.kind !== 'code' || !Array.isArray(x.params) || x.params.length > CODE_PARAM_MAX) return null;
  if (![x.speed, x.hue, x.saturation, x.contrast].every(isNum)) return null;
  const params: CodeParam[] = [];
  for (const raw of x.params) {
    const p = parseParam(raw);
    if (!p || params.some(q => q.name === p.name)) return null;
    params.push(p);
  }
  if (x.colors !== undefined && !Array.isArray(x.colors)) return null;
  const rawColors: unknown[] = x.colors ?? [];
  if (rawColors.length > CODE_COLOR_MAX || rawColors.length + params.length > CODE_PARAM_MAX) return null;
  const colors: CodeColor[] = [];
  for (const raw of rawColors) {
    const c = parseColor(raw);
    if (!c || colors.some(q => q.name === c.name)) return null;
    const uniforms: readonly string[] = codeColorUniforms(c.name);
    if (params.some(p => uniforms.includes(p.name))) return null;
    colors.push(c);
  }
  return {
    v: 1,
    kind: 'code',
    params,
    ...(colors.length > 0 ? { colors } : {}),
    speed: clamp(x.speed as number, -100, 100),
    hue: clamp(x.hue as number, 0, 1),
    saturation: clamp(x.saturation as number, 0, 2),
    contrast: clamp(x.contrast as number, 0, 2),
  };
}
