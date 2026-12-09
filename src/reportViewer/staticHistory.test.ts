import { describe, expect, it } from 'vitest';
import { staticHistory } from './staticHistory';

describe('staticHistory', () => {
  const history = staticHistory([1000, 5000], [{ id: 'cpu', kind: 'cpu', name: 'CPU', points: [{ t: 1000, avg: 1, max: 2 }] }], 6);

  it('holds the window at the session span, never live and never loading', () => {
    expect(history.domain).toEqual([1000, 5000]);
    expect(history.stripDomain).toEqual([1000, 5000]);
    expect(history.following).toBe(false);
    expect(history.loading).toBe(false);
    expect(history.error).toBe(false);
    expect(history.supported).toBe(true);
    expect(history.stepSeconds).toBe(6);
  });

  it('carries the embedded series and ignores navigation', () => {
    expect(history.series.map(s => s.id)).toEqual(['cpu']);
    expect(history.onChartWheelZoom(3000, 0.5)).toBe(false);
    history.onChartDragSelect(2000, 3000);
    expect(history.domain).toEqual([1000, 5000]);
  });
});
