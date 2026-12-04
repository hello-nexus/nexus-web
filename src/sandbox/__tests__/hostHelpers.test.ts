// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  sliderFormatter, inputSanitizer, toggleKey, stringList, clampLines, infoRowTone,
  swatchColors, noticeLevel, oneOf, MAX_SWATCHES, MAX_LINES,
} from '../ui/hostHelpers';

describe('sliderFormatter', () => {
  it('keeps the native readout when nothing is asked for', () => {
    expect(sliderFormatter(undefined, undefined)).toBeUndefined();
    expect(sliderFormatter('bogus', 5)).toBeUndefined();
  });
  it('formats each closed format with the unit suffix', () => {
    expect(sliderFormatter('percent', undefined)!(41.6)).toBe('42%');
    expect(sliderFormatter('int', ' ms')!(12.7)).toBe('13 ms');
    expect(sliderFormatter('decimal1', 'x')!(1.25)).toBe('1.3x');
    expect(sliderFormatter('decimal2', undefined)!(1.5)).toBe('1.50');
  });
  it('applies a lone unit to the plain value and caps its length', () => {
    expect(sliderFormatter(undefined, 'ms')!(7)).toBe('7ms');
    expect(sliderFormatter(undefined, 'abcdefghijkl')!(1)).toBe('1abcdefgh');
  });
});

describe('inputSanitizer', () => {
  it('has none for an unknown kind', () => {
    expect(inputSanitizer(undefined)).toBeUndefined();
    expect(inputSanitizer('regex')).toBeUndefined();
  });
  it('digits keeps digits only', () => {
    expect(inputSanitizer('digits')!('a1-2.3b')).toBe('123');
  });
  it('integer keeps one leading minus', () => {
    expect(inputSanitizer('integer')!('-4-5.6')).toBe('-456');
    expect(inputSanitizer('integer')!('7-')).toBe('7');
  });
  it('decimal keeps one dot', () => {
    expect(inputSanitizer('decimal')!('-1.2.3')).toBe('-1.23');
    expect(inputSanitizer('decimal')!('x.5')).toBe('.5');
  });
});

describe('toggleKey', () => {
  it('adds and removes a key and keeps option order', () => {
    const keys = ['a', 'b', 'c'];
    expect(toggleKey(keys, ['c'], 'a')).toEqual(['a', 'c']);
    expect(toggleKey(keys, ['a', 'c'], 'a')).toEqual(['c']);
  });
  it('drops keys that are not options', () => {
    expect(toggleKey(['a'], ['zzz'], 'a')).toEqual(['a']);
  });
});

describe('stringList, clampLines', () => {
  it('drops non-strings and caps the count and the length', () => {
    expect(stringList(['a', 1, 'b', null, 'c'], 2)).toEqual(['a', 'b']);
    expect(stringList('nope', 5)).toEqual([]);
    expect(stringList(['x'.repeat(900)], 1)[0].length).toBe(500);
  });
  it('clampLines wants a whole number of at least one and caps it', () => {
    expect(clampLines(0)).toBeUndefined();
    expect(clampLines(-2)).toBeUndefined();
    expect(clampLines(NaN)).toBeUndefined();
    expect(clampLines('3')).toBeUndefined();
    expect(clampLines(2.9)).toBe(2);
    expect(clampLines(500)).toBe(MAX_LINES);
  });
});

describe('infoRowTone, noticeLevel, oneOf', () => {
  it('maps contract tones onto the native row tones', () => {
    expect(infoRowTone('accent-glow')).toBe('accent');
    expect(infoRowTone('text-faded')).toBe('dim');
    expect(infoRowTone('good')).toBe('good');
    expect(infoRowTone('#ff0000')).toBe('default');
    expect(infoRowTone(undefined)).toBe('default');
  });
  it('noticeLevel falls back to info', () => {
    expect(noticeLevel('critical')).toBe('critical');
    expect(noticeLevel('loud')).toBe('info');
  });
  it('oneOf accepts only listed strings', () => {
    expect(oneOf('wide', ['default', 'wide'] as const)).toBe('wide');
    expect(oneOf('huge', ['default', 'wide'] as const)).toBeUndefined();
    expect(oneOf(3, ['a'] as const)).toBeUndefined();
  });
});

describe('swatchColors', () => {
  it('normalizes hex, greys an invalid entry in place, and caps the count', () => {
    expect(swatchColors(['#F80', 'red', '#102030'])).toEqual(['#ff8800', '#808080', '#102030']);
    expect(swatchColors(new Array(100).fill('#fff')).length).toBe(MAX_SWATCHES);
    expect(swatchColors('nope')).toEqual([]);
  });
  it('never forwards CSS riding on a colour', () => {
    expect(swatchColors(['#fff;background:url(x)'])).toEqual(['#808080']);
  });
});
