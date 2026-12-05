import { describe, expect, it } from 'vitest';
import { secondsDisplay } from './secondsDisplay';

describe('secondsDisplay', () => {
  const d = secondsDisplay(10, s => `${s} s`);

  it('shows slider units as seconds with one decimal', () => {
    expect(d.formatValue(10)).toBe('1.0 s');
    expect(d.formatValue(35)).toBe('3.5 s');
    expect(d.formatValue(0)).toBe('0.0 s');
  });

  it('turns typed seconds into slider units and back', () => {
    expect(d.entryMap.fromEntry(3)).toBe(30);
    expect(d.entryMap.fromEntry(0.25)).toBe(3);
    expect(d.entryMap.toEntry(30)).toBe(3);
    expect(d.entryMap.toEntry(d.entryMap.fromEntry(1.5))).toBe(1.5);
  });
});
