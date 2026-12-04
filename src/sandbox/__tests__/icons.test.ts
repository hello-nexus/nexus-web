// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ICON_TABLE, lookupIcon, isKnownIcon, weatherIcon } from '../ui/icons';
import { weatherGlyph } from '../../panel/widgets/weather/WeatherIcon';

afterEach(() => vi.restoreAllMocks());

describe('icon table', () => {
  it('keeps the original names and stays a curated set', () => {
    for (const n of ['cpu', 'play', 'thermometer', 'cloud-rain', 'monitor-pc', 'trash']) expect(isKnownIcon(n)).toBe(true);
    const n = Object.keys(ICON_TABLE).length;
    expect(n).toBeGreaterThan(70);
    expect(n).toBeLessThan(200);
  });
  it('has lowercase kebab names only', () => {
    for (const k of Object.keys(ICON_TABLE)) expect(k).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe('lookupIcon', () => {
  it('resolves a known name case-insensitively without warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(lookupIcon(' Heart ')).toBe(ICON_TABLE.heart);
    expect(warn).not.toHaveBeenCalled();
  });
  it('is silent for an absent name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(lookupIcon(undefined)).toBeUndefined();
    expect(lookupIcon('')).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });
  it('warns once per unknown name and returns a placeholder only where asked', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(lookupIcon('no-such-glyph', true)).toBeDefined();
    expect(lookupIcon('no-such-glyph', false)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('no-such-glyph');
  });
  it('does not resolve names off the object prototype', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(lookupIcon('constructor', false)).toBeUndefined();
    expect(isKnownIcon('__proto__')).toBe(false);
  });
});

describe('weatherIcon', () => {
  it('uses the shared WMO table, day and night', () => {
    expect(weatherIcon(0, false)).toBe(weatherGlyph(0, false));
    expect(weatherIcon(0, true)).toBe(weatherGlyph(0, true));
    expect(weatherIcon(0, true)).not.toBe(weatherIcon(0, false));
    expect(weatherIcon(63, undefined)).toBe(weatherGlyph(63, false));
  });
  it('ignores a non-numeric code', () => {
    expect(weatherIcon('0', false)).toBeUndefined();
    expect(weatherIcon(NaN, false)).toBeUndefined();
  });
});
