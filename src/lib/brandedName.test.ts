import { describe, expect, it } from 'vitest';
import { brandedName } from './brandedName';

describe('brandedName', () => {
  it('prefixes the brand to a bare model', () => {
    expect(brandedName('iBUYPOWER', 'LMK100')).toBe('iBUYPOWER LMK100');
    expect(brandedName('Lian Li', 'HydroShift II Pump Ring')).toBe('Lian Li HydroShift II Pump Ring');
  });

  it('does not double a brand the name already starts with, in any case', () => {
    expect(brandedName('HYTE', 'HYTE Keeb TKL')).toBe('HYTE Keeb TKL');
    expect(brandedName('Corsair', 'CORSAIR Vengeance RGB')).toBe('CORSAIR Vengeance RGB');
    expect(brandedName('Lian Li', 'Lian Li - Port 1')).toBe('Lian Li - Port 1');
    expect(brandedName('Nollie', 'Nollie')).toBe('Nollie');
  });

  it('treats a brand that is only the start of a longer word as missing', () => {
    expect(brandedName('Arc', 'Arctic Liquid Freezer')).toBe('Arc Arctic Liquid Freezer');
  });

  it('keeps the name when the brand is unknown', () => {
    expect(brandedName(null, 'G502 HERO')).toBe('G502 HERO');
    expect(brandedName(undefined, 'Memory')).toBe('Memory');
    expect(brandedName('  ', 'Memory')).toBe('Memory');
  });
});
