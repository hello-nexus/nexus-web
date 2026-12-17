import { describe, expect, it } from 'vitest';
import { withPrefill } from './WingmanPage';

describe('withPrefill', () => {
  it('uses the text for an empty or blank draft', () => {
    expect(withPrefill('', 'B: ', null)).toBe('B: ');
    expect(withPrefill('   ', 'B: ', null)).toBe('B: ');
  });
  it('replaces a previous request that still stands, with or without trailing whitespace', () => {
    expect(withPrefill('A: ', 'B: ', 'A: ')).toBe('B: ');
    expect(withPrefill('A:  \t', 'B: ', 'A: ')).toBe('B: ');
  });
  it('keeps only what the user typed after a previous request', () => {
    expect(withPrefill('A: more', 'B: ', 'A: ')).toBe('more B: ');
  });
  it('keeps a draft the user wrote without a previous request, or reworded away from it', () => {
    expect(withPrefill('hello', 'B: ', null)).toBe('hello B: ');
    expect(withPrefill('my own', 'B: ', 'A: ')).toBe('my own B: ');
  });
});
