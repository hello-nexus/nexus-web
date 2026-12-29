import { describe, expect, it } from 'vitest';
import { isShortWide, SHORT_WIDE_MAX_HEIGHT } from './shortWide';

// Immersive body sizes in zoomed CSS px and widget grids, measured on each panel in a headless browser.
const strip = { columns: 8, rows: 2 };

describe('isShortWide', () => {
  it('flags a bar panel with a strip grid at a large widget size', () => {
    expect(isShortWide(891, 204, strip)).toBe(true); // Meridian and Horizon at their largest widget size
    expect(isShortWide(817, 204, strip)).toBe(true); // Universal Screen 8.8 at Large
  });

  it('leaves every panel at its stock widget size alone', () => {
    expect(isShortWide(1748, 401, { columns: 16, rows: 4 })).toBe(false); // Meridian and Horizon at their default widget size
    expect(isShortWide(1585, 422, { columns: 16, rows: 4 })).toBe(false); // Y70 landscape
    expect(isShortWide(1424, 401, { columns: 14, rows: 4 })).toBe(false); // Xeneon Edge
    expect(isShortWide(401, 1503, { columns: 4, rows: 16 })).toBe(false); // Y70 portrait
  });

  it('leaves short, wide panels whose grid is not a strip alone', () => {
    expect(isShortWide(360, 124, { columns: 4, rows: 2 })).toBe(false); // E87 single tile
    expect(isShortWide(597, 205, { columns: 6, rows: 2 })).toBe(false); // E87 6x2
    expect(isShortWide(880, 302, { columns: 8, rows: 3 })).toBe(false); // E87 8x3
    expect(isShortWide(360, 174, { columns: 4, rows: 2 })).toBe(false); // Glacier Matrix single tile
    expect(isShortWide(762, 204, { columns: 6, rows: 2 })).toBe(false); // HYTE Y60 rotated at Large
  });

  it('keeps the stock 16x4 strip out by its height alone', () => {
    expect(isShortWide(1748, 401, { columns: 16, rows: 4 })).toBe(false);
    expect(isShortWide(1748, SHORT_WIDE_MAX_HEIGHT - 1, { columns: 16, rows: 4 })).toBe(true);
  });

  it('needs a short height, a wide shape and a known grid', () => {
    expect(isShortWide(500, 300, strip)).toBe(false);
    expect(isShortWide(2000, SHORT_WIDE_MAX_HEIGHT, strip)).toBe(false);
    expect(isShortWide(0, 0, strip)).toBe(false);
    expect(isShortWide(891, 204, undefined)).toBe(false);
  });
});
