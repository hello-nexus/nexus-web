/**
 * The recipe of an effect written as shader code (by Wingman) instead of built from Studio blocks.
 * It carries only the sliders and the base adjustments; the shader itself lives in the effect's frag.
 * Params come from model output, so every field is bounded here and the web stays the final validator.
 */

export const CODE_PARAM_MAX = 8;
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

export interface CodeRecipe {
  v: 1;
  kind: 'code';
  params: CodeParam[];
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

function parseParam(p: unknown): CodeParam | null {
  if (!isObj(p) || typeof p.name !== 'string' || !NAME_RE.test(p.name) || RESERVED.has(p.name)) return null;
  if (![p.min, p.max, p.def].every(isNum)) return null;
  const min = clamp(p.min as number, -CODE_VALUE_LIMIT, CODE_VALUE_LIMIT);
  const max = clamp(p.max as number, -CODE_VALUE_LIMIT, CODE_VALUE_LIMIT);
  if (min >= max) return null;
  const rawLabel = typeof p.label === 'string' ? p.label.trim() : '';
  const label = (rawLabel || p.name.slice(2)).slice(0, CODE_LABEL_MAX);
  return { name: p.name, label, min, max, def: clamp(p.def as number, min, max) };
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
  return {
    v: 1,
    kind: 'code',
    params,
    speed: clamp(x.speed as number, -100, 100),
    hue: clamp(x.hue as number, 0, 1),
    saturation: clamp(x.saturation as number, 0, 2),
    contrast: clamp(x.contrast as number, 0, 2),
  };
}
