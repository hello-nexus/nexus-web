export function closest(name: string, candidates: Iterable<string>): string | undefined;
export const q: (s: string) => string;
export const oneOf: (xs: readonly string[], max?: number) => string;
export const HEX: RegExp;
export const PROP_ALIASES: Readonly<Record<string, string>>;
export const NO_STYLE: readonly string[];
export const NO_STYLE_FIX: string;
export const DOM_TO_SDK: Readonly<Record<string, string>>;
export const NAMED_COLORS: Readonly<Record<string, string>>;
export function clip(s: unknown, max?: number): string;
export interface SpecLit { t: string; v?: unknown; raw?: unknown; node?: unknown }
export interface SpecHost {
  emit(code: string, message: string, fix: string | undefined, node: unknown, key: string): void;
  limits?(spec: unknown, lit: SpecLit, label: string): void;
  elements(lit: SpecLit): (SpecLit | undefined)[];
  entries(lit: SpecLit): { key: string | undefined; lit: SpecLit | undefined; node?: unknown }[];
  opaque(lit: SpecLit): boolean;
}
export interface SpecEnv { tones: Set<string>; icons: Set<string>; iconList: readonly string[] }
export function checkSpec(env: SpecEnv, spec: unknown, lit: SpecLit | undefined, label: string, host: SpecHost): void;
