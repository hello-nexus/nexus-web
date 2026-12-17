// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { encodeCb } from '../shared/cobrowseCodec';
import { isPingKey, isPrintable, keyInputs, modsOf, pasteInputs, pointerInput, wheelInput } from './inputMap';

const mods = (o: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {}) => ({
  altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...o,
});

describe('inputMap', () => {
  it('packs modifiers into the codec bitmask', () => {
    expect(modsOf(mods())).toBe(0);
    expect(modsOf(mods({ altKey: true, shiftKey: true }))).toBe(1 | 8);
    expect(modsOf(mods({ ctrlKey: true, metaKey: true }))).toBe(2 | 4);
  });

  it('sends printable keys as a key event plus text, and others as the key event alone', () => {
    expect(keyInputs('keydown', { ...mods(), key: 'a', code: 'KeyA' })).toEqual([
      { kind: 'keydown', key: 'a', code: 'KeyA', mods: 0 },
      { kind: 'text', text: 'a' },
    ]);
    expect(keyInputs('keydown', { ...mods(), key: 'Enter', code: 'Enter' })).toHaveLength(1);
    expect(keyInputs('keyup', { ...mods(), key: 'a', code: 'KeyA' })).toHaveLength(1);
    expect(keyInputs('keydown', { ...mods({ ctrlKey: true }), key: 'c', code: 'KeyC' })).toHaveLength(1);
  });

  it('treats AltGr text as printable but not Ctrl or Meta shortcuts', () => {
    expect(isPrintable({ ...mods({ ctrlKey: true, altKey: true }), key: '@', code: 'KeyQ' })).toBe(true);
    expect(isPrintable({ ...mods({ metaKey: true }), key: 'v', code: 'KeyV' })).toBe(false);
    expect(isPrintable({ ...mods(), key: 'Shift', code: 'ShiftLeft' })).toBe(false);
  });

  it('recognizes Alt+P as a ping and nothing else', () => {
    expect(isPingKey({ ...mods({ altKey: true }), key: 'p', code: 'KeyP' })).toBe(true);
    expect(isPingKey({ ...mods({ altKey: true, ctrlKey: true }), key: 'p', code: 'KeyP' })).toBe(false);
    expect(isPingKey({ ...mods(), key: 'p', code: 'KeyP' })).toBe(false);
  });

  it('builds pointer and wheel inputs in customer coordinates', () => {
    expect(pointerInput('down', { x: 10.5, y: 20 }, { ...mods(), button: 2, buttons: 2 })).toEqual({
      kind: 'down', x: 10.5, y: 20, button: 2, buttons: 2, mods: 0,
    });
    expect(wheelInput({ x: 1, y: 2 }, { ...mods({ ctrlKey: true }), deltaX: 0.4, deltaY: -119.6 })).toEqual({
      kind: 'wheel', x: 1, y: 2, dx: 0, dy: -120, mods: 2,
    });
  });

  it('splits a large paste into chunks the customer accepts, in order and without breaking a pair', () => {
    const text = '\u0001'.repeat(2000) + '\u{1F600}'.repeat(1100);
    const chunks = pasteInputs(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((c) => c.text).join('')).toBe(text.slice(0, 4096));
    for (const chunk of chunks) {
      expect(chunk.kind).toBe('text');
      expect(encodeCb({ type: 'input', input: chunk }).length).toBeLessThan(16 * 1024);
      expect(/[\ud800-\udbff]$/.test(chunk.text ?? '')).toBe(false);
    }
    expect(pasteInputs('')).toEqual([]);
  });
});
