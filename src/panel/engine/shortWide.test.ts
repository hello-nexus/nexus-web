import { describe, expect, it } from 'vitest';
import { isShortWide, SHORT_WIDE_MAX_HEIGHT } from './shortWide';

// Immersive body sizes in zoomed CSS px, measured on each panel in a headless browser.
describe('isShortWide', () => {
  it('flags a bar panel at a large widget size', () => {
    expect(isShortWide(891, 204)).toBe(true); // Horizon at its largest widget size
    expect(isShortWide(817, 204)).toBe(true); // Universal Screen 8.8 at Large
  });

  it('leaves every panel at its stock widget size alone', () => {
    expect(isShortWide(1748, 401)).toBe(false); // Horizon at its default widget size
    expect(isShortWide(1585, 422)).toBe(false); // Y70 landscape
    expect(isShortWide(1424, 401)).toBe(false); // Xeneon Edge
    expect(isShortWide(874, 402)).toBe(false); // phone landscape
    expect(isShortWide(401, 1503)).toBe(false); // Y70 portrait
    expect(isShortWide(2107, 1185)).toBe(false); // 1440p monitor
  });

  it('needs both a short height and a wide shape', () => {
    expect(isShortWide(500, 300)).toBe(false);
    expect(isShortWide(2000, SHORT_WIDE_MAX_HEIGHT)).toBe(false);
    expect(isShortWide(0, 0)).toBe(false);
  });
});
