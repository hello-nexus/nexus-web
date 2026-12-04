// Pure helpers behind the host renderers: every prop an author sends is
// untrusted, so each of these narrows a raw value to a closed set or a capped
// list before a component sees it. Kept free of React so they test directly.

import { hexTone } from './tokens';

/** Caps on author-supplied lists, so a runaway worker cannot flood the host tree. */
export const MAX_ROWS = 100;
export const MAX_SWATCHES = 24;
export const MAX_BULLETS = 20;
export const MAX_ACTIONS = 3;
export const MAX_TEXT = 500;
export const MAX_LINES = 20;
/** Longest unit suffix a slider readout takes. */
export const MAX_UNIT_LENGTH = 8;
export const SPARKLINE_HEIGHT = { min: 8, max: 200, fallback: 24 } as const;
export const SPARKLINE_STROKE = { min: 0.5, max: 6, fallback: 1.5 } as const;
export const SPARKLINE_SAMPLES = { min: 2, max: 500 } as const;
export const AVATAR_SIZE = { min: 12, max: 128 } as const;

/** `v` as a finite number held inside [min, max], or the fallback when it is not a number. */
export function clampNum(v: unknown, min: number, max: number, fallback?: number): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

export type SliderFormat = 'percent' | 'int' | 'decimal1' | 'decimal2';
const SLIDER_FORMATS: readonly string[] = ['percent', 'int', 'decimal1', 'decimal2'];

/**
 * The slider's value readout from a declarative format plus a unit suffix; a
 * function cannot cross the worker boundary. Undefined keeps the native default.
 */
export function sliderFormatter(format: unknown, unit: unknown): ((v: number) => string) | undefined {
  const f = typeof format === 'string' && SLIDER_FORMATS.includes(format) ? (format as SliderFormat) : undefined;
  const suffix = typeof unit === 'string' ? unit.slice(0, MAX_UNIT_LENGTH) : '';
  if (!f && !suffix) return undefined;
  return (v: number) => {
    switch (f) {
      case 'percent': return `${Math.round(v)}%${suffix}`;
      case 'decimal1': return `${v.toFixed(1)}${suffix}`;
      case 'decimal2': return `${v.toFixed(2)}${suffix}`;
      default: return `${f === 'int' ? Math.round(v) : v}${suffix}`;
    }
  };
}

export type InputSanitize = 'digits' | 'integer' | 'decimal';

/** What a field accepts, as an enum in place of the native `sanitize` function. */
export function inputSanitizer(kind: unknown): ((value: string) => string) | undefined {
  switch (kind) {
    case 'digits': return (v) => v.replace(/\D/g, '');
    case 'integer': return (v) => {
      const neg = v.startsWith('-');
      return (neg ? '-' : '') + v.replace(/\D/g, '');
    };
    case 'decimal': return (v) => {
      const neg = v.startsWith('-');
      const body = v.replace(/[^\d.]/g, '');
      const dot = body.indexOf('.');
      const clean = dot < 0 ? body : body.slice(0, dot + 1) + body.slice(dot + 1).replace(/\./g, '');
      return (neg ? '-' : '') + clean;
    };
    default: return undefined;
  }
}

/** The multi-select value after pressing `key`: toggled, in option order. */
export function toggleKey(optionKeys: readonly string[], current: readonly string[], key: string): string[] {
  const next = new Set(current);
  if (next.has(key)) next.delete(key); else next.add(key);
  return optionKeys.filter((k) => next.has(k));
}

/** A string list capped in length and per-entry size; anything that is not a string is dropped. */
export function stringList(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((s): s is string => typeof s === 'string').slice(0, max).map((s) => s.slice(0, MAX_TEXT));
}

/** A whole line count for a clamp, or undefined for none. */
export function clampLines(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const n = Math.trunc(v);
  return n >= 1 ? Math.min(n, MAX_LINES) : undefined;
}

export type NativeRowTone = 'default' | 'accent' | 'good' | 'warn' | 'bad' | 'dim';

/** The contract's tone tokens mapped onto the six tones an info row has. */
export function infoRowTone(tone: unknown): NativeRowTone {
  switch (typeof tone === 'string' ? tone.toLowerCase() : '') {
    case 'accent': case 'accent-deep': case 'accent-glow': return 'accent';
    case 'good': return 'good';
    case 'warn': return 'warn';
    case 'bad': return 'bad';
    case 'text-dim': case 'text-faded': return 'dim';
    default: return 'default';
  }
}

/** Valid `#rgb` or `#rrggbb` colors only (normalized to `#rrggbb`), capped; an invalid entry keeps its slot as a neutral grey so indices stay aligned. */
export function swatchColors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_SWATCHES).map((c) => hexTone(c) ?? '#808080');
}

export type NoticeLevel = 'info' | 'warning' | 'critical';
export function noticeLevel(v: unknown, fallback: NoticeLevel = 'info'): NoticeLevel {
  return v === 'info' || v === 'warning' || v === 'critical' ? v : fallback;
}

/** `v` when it is one of `allowed`, else undefined. */
export function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}
