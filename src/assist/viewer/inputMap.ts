// Turns rep DOM events into cb input messages (customer client coordinates).

import type { CbInput } from '../shared/cobrowseCodec';

export const MOD_ALT = 1;
export const MOD_CTRL = 2;
export const MOD_META = 4;
export const MOD_SHIFT = 8;

export interface ModifierState {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export function modsOf(e: ModifierState): number {
  return (e.altKey ? MOD_ALT : 0) | (e.ctrlKey ? MOD_CTRL : 0) | (e.metaKey ? MOD_META : 0) | (e.shiftKey ? MOD_SHIFT : 0);
}

export interface KeyLike extends ModifierState {
  key: string;
  code: string;
}

/** Alt+P points at the spot under the rep's pointer, like an Alt-click. */
export function isPingKey(e: KeyLike): boolean {
  return e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyP';
}

/** A single typed character: it goes into the focused field as text, besides the key events. */
export function isPrintable(e: KeyLike): boolean {
  if (e.key.length === 0 || [...e.key].length !== 1) return false;
  if (e.metaKey) return false;
  // AltGr reports ctrl and alt together and does produce text.
  return !e.ctrlKey || e.altKey;
}

export function keyInputs(kind: 'keydown' | 'keyup', e: KeyLike): CbInput[] {
  const base: CbInput = { kind, key: e.key, code: e.code, mods: modsOf(e) };
  if (kind === 'keydown' && isPrintable(e)) return [base, { kind: 'text', text: e.key }];
  return [base];
}

export function pointerInput(
  kind: 'move' | 'down' | 'up' | 'click' | 'contextmenu',
  point: { x: number; y: number },
  e: ModifierState & { button: number; buttons: number },
): CbInput {
  return { kind, x: point.x, y: point.y, button: e.button, buttons: e.buttons, mods: modsOf(e) };
}

export function wheelInput(point: { x: number; y: number }, e: ModifierState & { deltaX: number; deltaY: number }): CbInput {
  return { kind: 'wheel', x: point.x, y: point.y, dx: Math.round(e.deltaX), dy: Math.round(e.deltaY), mods: modsOf(e) };
}
