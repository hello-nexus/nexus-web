import { describe, it, expect } from 'vitest';
import { formatProbe, percentile } from '../frameProbe';

describe('frameProbe formatting', () => {
  it('computes percentiles over a sorted window', () => {
    const s = [16, 16, 17, 33, 60];
    expect(percentile(s, 0.5)).toBe(17);
    expect(percentile(s, 0.99)).toBe(60);
    expect(percentile([], 0.5)).toBe(0);
  });

  it('keeps both log fields within the service 64 char cap', () => {
    const deltas = Array.from({ length: 1800 }, (_, i) => (i % 40 === 0 ? 120.4 : 16.7));
    const { surface, transport } = formatProbe({
      deltas, longTasks: 123, longTaskMs: 98765.4, sprites: 9999, msgs: 999999, kb: 9999999, memo: false,
    });
    expect(surface.length).toBeLessThanOrEqual(64);
    expect(transport.length).toBeLessThanOrEqual(64);
    expect(surface).toContain('o50=45');
    expect(transport).toContain('memo=0');
  });
});
