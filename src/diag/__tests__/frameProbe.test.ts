import { describe, it, expect } from 'vitest';
import { formatDom, formatImages, formatPhases, formatProbe, parseToggles, percentile } from '../frameProbe';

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
      deltas, longTasks: 123, longTaskMs: 98765.4, sprites: 9999, msgs: 999999, kb: 9999999,
    });
    expect(surface.length).toBeLessThanOrEqual(64);
    expect(transport.length).toBeLessThanOrEqual(64);
    expect(surface).toContain('o50=45');
  });
});

describe('phase lines', () => {
  it('derives other from the long-task total and stays within 64 chars', () => {
    const { surface, transport } = formatPhases({
      msg: 12345.6, mut: 12345, rnd: 12345, spr: 12345, img: 12345, longTaskMs: 29999, rn: 99999, sn: 99999, mn: 99999, qAvg: 123, qMax: 12345,
    });
    expect(surface.length).toBeLessThanOrEqual(64);
    expect(transport.length).toBeLessThanOrEqual(64);
    const lo = formatPhases({ msg: 10, mut: 5, rnd: 20, spr: 30, img: 5, longTaskMs: 100, rn: 1, sn: 1, mn: 1, qAvg: 0, qMax: 0 });
    expect(lo.surface).toContain('other=30');
    expect(formatPhases({ msg: 500, mut: 0, rnd: 0, spr: 0, img: 0, longTaskMs: 10, rn: 0, sn: 0, mn: 0, qAvg: 0, qMax: 0 }).surface).toContain('other=0');
  });

  it('keeps the image and dom lines within 64 chars', () => {
    const im = formatImages({ created: 99999, hit: 99999, chg: 99999, timeouts: 9999, decN: 99999, decMs: 99999, decFail: 999, entries: 256, heldMpx: 16.4 });
    expect(im.surface.length).toBeLessThanOrEqual(64);
    expect(im.transport.length).toBeLessThanOrEqual(64);
    const d = formatDom({ nodes: 99999, sampled: 120, flt: 120, xf: 120, wc: 120, shd: 120, op: 120, bf: 120, sprites: 999, big: 99, layerMpx: 123.4, urls: 999, urlKb: 99999, natMpx: 99.9 });
    expect(d.surface.length).toBeLessThanOrEqual(64);
    expect(d.transport.length).toBeLessThanOrEqual(64);
  });

  it('parses only known toggles', () => {
    expect([...parseToggles('nobg, NoFlat,bogus,,freezesrc')].sort()).toEqual(['freezesrc', 'nobg', 'noflat']);
    expect(parseToggles(null).size).toBe(0);
  });
});
