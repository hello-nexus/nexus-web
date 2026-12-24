// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { fitToGrid, fitPageCount, pageKeysOffFor, type FitGridPreset, type FitGridTarget, type PageKeysOff } from './deckLayout';
import type { DeckConfig } from './types';
import vectorsFile from './fitToGrid.vectors.json';

interface FitToGridVectorCase {
  name: string;
  presetCols: number;
  presetRows: number;
  targetCols: number;
  targetRows: number;
  targetKind: FitGridTarget['kind'];
  pageNav?: boolean;
  pageKeysOff?: PageKeysOff;
  preset: DeckConfig;
  expected: DeckConfig;
}

const { cases } = vectorsFile as { description: string; cases: FitToGridVectorCase[] };

describe('fitToGrid (shared vectors, mirrored in nexus-service/tests/Deck/fitToGrid.vectors.json)', () => {
  it.each(cases)('$name', ({ presetCols, presetRows, targetCols, targetRows, targetKind, pageNav, pageKeysOff, preset, expected }) => {
    const result = fitToGrid(
      { cols: presetCols, rows: presetRows, deck: preset },
      { cols: targetCols, rows: targetRows, kind: targetKind, pageNav, pageKeysOff },
    );
    expect(result).toEqual(expected);
  });
});

describe('fitToGrid edge cases', () => {
  it('carries the deck-wide default title style through unchanged', () => {
    const preset: FitGridPreset = {
      cols: 2, rows: 2,
      deck: { pages: [{ slots: [] }], defaultTitleStyle: { show: true, bold: true } },
    };
    const target: FitGridTarget = { cols: 2, rows: 2, kind: 'widget' };
    expect(fitToGrid(preset, target).defaultTitleStyle).toEqual({ show: true, bold: true });
  });

  it('never emits zero pages, even for an authored deck with no pages', () => {
    const preset: FitGridPreset = { cols: 2, rows: 2, deck: { pages: [] } };
    const target: FitGridTarget = { cols: 2, rows: 2, kind: 'widget' };
    const result = fitToGrid(preset, target);
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0].slots).toHaveLength(4);
  });

  it('truncates instead of chunking below the minimum viable target (T < 3), never looping', () => {
    const preset: FitGridPreset = { cols: 4, rows: 1, deck: { pages: [{ slots: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] }] } };
    const target: FitGridTarget = { cols: 2, rows: 1, kind: 'widget' };
    const result = fitToGrid(preset, target);
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0].slots).toEqual([{ label: 'a' }, { label: 'b' }]);
  });
});

describe('fitPageCount', () => {
  it('reports 1 when the authored content fits the target', () => {
    const preset: FitGridPreset = { cols: 2, rows: 2, deck: { pages: [{ slots: [{ label: 'a' }] }] } };
    expect(fitPageCount(preset, { cols: 2, rows: 2, kind: 'physical' })).toBe(1);
  });

  it('reports the number of chunked pages when the authored content overflows', () => {
    const preset: FitGridPreset = {
      cols: 5, rows: 1,
      deck: { pages: [{ slots: [{ label: 'a' }, { label: 'b' }, { label: 'c' }, { label: 'd' }, { label: 'e' } ] }] },
    };
    expect(fitPageCount(preset, { cols: 3, rows: 1, kind: 'physical' })).toBe(3);
  });
});

describe('pageKeysOffFor (mirrors StreamDeckModel.PageKeysOffFor)', () => {
  const strip = { width: 800, height: 100, kind: 'touchStrip' };
  it.each([
    ['Plus (touch strip)', { format: 'jpeg', encoders: 4, screen: strip }, { swipe: true, encoders: 4 }],
    ['Neo (touch keys)', { format: 'jpeg', encoders: 0, touchKeys: 2, screen: { width: 248, height: 58, kind: 'infoScreen' } }, { swipe: true, encoders: 0 }],
    ['Galleon (dials, no touch strip)', { format: 'jpeg', encoders: 2, screen: { width: 720, height: 384, kind: 'dialScreen' } }, { swipe: false, encoders: 2 }],
    ['Studio (dials, no screen)', { format: 'jpeg', encoders: 2, screen: null }, { swipe: false, encoders: 2 }],
  ])('%s with Off', (_name, deck, expected) => {
    expect(pageKeysOffFor({ ...deck, pageKeys: 'off' })).toEqual(expected);
    expect(pageKeysOffFor({ ...deck, pageKeys: 'auto' })).toBeUndefined();
    expect(pageKeysOffFor(deck)).toBeUndefined();
  });

  it.each([
    ['MK.2 (keys only)', { format: 'jpeg', encoders: 0, screen: null }],
    ['Pedal (no key images)', { format: '', encoders: 0, screen: null }],
  ])('never applies on %s', (_name, deck) => {
    expect(pageKeysOffFor({ ...deck, pageKeys: 'off' })).toBeUndefined();
  });

  it('gives a Galleon page its arrows back when its Page dial is changed', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }], dials: [{ action: { type: 'page' } }] }, { slots: [{ label: 'b' }] }] };
    const target: FitGridTarget = { cols: 3, rows: 4, kind: 'physical', pageKeysOff: { swipe: false, encoders: 2 } };
    expect(fitToGrid({ cols: 3, rows: 4, deck }, target).pages[0].slots.some(s => s.auto)).toBe(false);

    const changed: DeckConfig = { pages: [{ ...deck.pages[0], dials: [{ action: { type: 'volume' } }] }, deck.pages[1]] };
    expect(fitToGrid({ cols: 3, rows: 4, deck: changed }, target).pages[0].slots[11]).toEqual({ action: { type: 'page', op: 'next' }, auto: true });
  });
});
