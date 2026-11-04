import { describe, expect, it } from 'vitest';
import type { WingmanExchange, WingmanProvider } from '../../../api/wingman';
import { appendExchange, formatCostUsd, modelForProvider, prependOlder, totalCostUsd } from './wingmanUtils';

function ex(id: string, costUsd: number | null): WingmanExchange {
  return {
    id, ts: '2026-11-04T10:00:00Z', question: 'q', answer: 'a', provider: 'p', model: 'm', effort: 'low',
    actions: [], error: null, durationMs: 1,
    usage: costUsd === null ? null : { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd },
  };
}

describe('totalCostUsd', () => {
  it('sums usage costs and treats missing usage as zero', () => {
    expect(totalCostUsd([ex('a', 0.5), ex('b', null), ex('c', 0.25)])).toBeCloseTo(0.75);
    expect(totalCostUsd([])).toBe(0);
  });
});

describe('formatCostUsd', () => {
  it('uses two decimals normally and four for sub-cent amounts', () => {
    expect(formatCostUsd(1.2)).toContain('1.20');
    expect(formatCostUsd(0.0012)).toContain('0.0012');
    expect(formatCostUsd(0)).toContain('0.00');
  });
});

describe('stream merging', () => {
  it('prepends older exchanges in order and drops ids already loaded', () => {
    const merged = prependOlder([ex('c', 0), ex('d', 0)], [ex('a', 0), ex('b', 0), ex('c', 0)]);
    expect(merged.map((e) => e.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('appends a new exchange once', () => {
    const loaded = [ex('a', 0)];
    expect(appendExchange(loaded, ex('b', 0)).map((e) => e.id)).toEqual(['a', 'b']);
    expect(appendExchange(loaded, ex('a', 0)).map((e) => e.id)).toEqual(['a']);
  });
});

describe('modelForProvider', () => {
  const provider: WingmanProvider = { id: 'p', label: 'P', available: true, models: [{ id: 'm1', label: 'M1' }, { id: 'm2', label: 'M2' }] };

  it('keeps the current model when the provider offers it, otherwise the first', () => {
    expect(modelForProvider(provider, 'm2')).toBe('m2');
    expect(modelForProvider(provider, 'other')).toBe('m1');
    expect(modelForProvider({ ...provider, models: [] }, 'm1')).toBeUndefined();
  });
});
