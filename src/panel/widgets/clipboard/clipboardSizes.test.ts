// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { APP_REGISTRY, keepsFreeformSpan } from '../registry';
import { snapLegacySize } from '../../engine/legacySize';

const { meta } = APP_REGISTRY.clipboard;

describe('clipboard stored spans', () => {
  it('keeps a freeform span from 4x4 up', () => {
    for (const size of ['5x4', '4x5', '6x4', '4x6', '8x8'] as const) expect(keepsFreeformSpan(meta, size), size).toBe(true);
  });

  it('snaps spans below 4x4 in either side to a declared size', () => {
    for (const size of ['1x2', '2x1', '3x2', '2x3', '3x3', '5x3', '3x5'] as const) {
      expect(keepsFreeformSpan(meta, size), size).toBe(false);
      expect(meta.sizes, size).toContain(snapLegacySize('clipboard', size));
    }
  });

  it('leaves other freeform widgets keeping any span', () => {
    expect(keepsFreeformSpan(APP_REGISTRY.gallery.meta, '3x2')).toBe(true);
  });
});
