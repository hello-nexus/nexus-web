import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { clampBox, staticHistory, useReportViewport } from './staticHistory';
import type { MetricHistorySeries } from '../api/monitoringHistory';

const FULL: [number, number] = [0, 600_000];
const series: MetricHistorySeries[] = [{
  id: 'cpu', kind: 'cpu', name: 'CPU',
  points: Array.from({ length: 61 }, (_, i) => ({ t: i * 10_000, avg: i, max: i + 1 })),
}];

describe('clampBox', () => {
  it('keeps the box inside the session, shifting rather than shrinking, and no narrower than the page minimum', () => {
    expect(clampBox(-50_000, 10_000, FULL)).toEqual([0, 60_000]);
    expect(clampBox(590_000, 900_000, FULL)).toEqual([290_000, 600_000]);
  });

  it('never exceeds the whole session', () => {
    expect(clampBox(-1e6, 1e7, FULL)).toEqual(FULL);
    expect(clampBox(0, 5_000, [0, 30_000])).toEqual([0, 30_000]);
  });
});

describe('useReportViewport', () => {
  it('starts on the whole session and resets back to it', () => {
    const { result } = renderHook(() => useReportViewport(FULL));
    expect(result.current.box).toEqual(FULL);
    act(() => result.current.onChartDragSelect(100_000, 200_000));
    expect(result.current.box).toEqual([100_000, 200_000]);
    act(() => result.current.reset());
    expect(result.current.box).toEqual(FULL);
  });

  it('wheel zoom in narrows about the cursor and zoom out stops at the session', () => {
    const { result } = renderHook(() => useReportViewport(FULL));
    let moved = false;
    act(() => { moved = result.current.onChartWheelZoom(300_000, 0.5); });
    expect(moved).toBe(true);
    const [from, to] = result.current.box;
    expect(to - from).toBe(300_000);
    act(() => { result.current.onChartWheelZoom(300_000, 100); });
    expect(result.current.box).toEqual(FULL);
    act(() => { moved = result.current.onChartWheelZoom(300_000, 2); });
    expect(moved).toBe(false);
  });

  it('a burst of wheel notches compounds and every notch reports that it moved', () => {
    const { result } = renderHook(() => useReportViewport(FULL));
    const moved: boolean[] = [];
    act(() => {
      moved.push(result.current.onChartWheelZoom(300_000, 0.8));
      moved.push(result.current.onChartWheelZoom(300_000, 0.8));
    });
    expect(moved).toEqual([true, true]);
    const [from, to] = result.current.box;
    expect(to - from).toBe(384_000);
  });

  it('seek-bar drags move the box within the session and flag dragging until the end', () => {
    const { result } = renderHook(() => useReportViewport(FULL));
    act(() => result.current.onBrushChange(100_000, 200_000, 'drag'));
    expect(result.current.dragging).toBe(true);
    act(() => result.current.onBrushChange(500_000, 700_000, 'end'));
    expect(result.current.dragging).toBe(false);
    expect(result.current.box[1]).toBe(600_000);
  });
});

describe('staticHistory', () => {
  it('serves the whole session until zoomed, with no live edge and no loading', () => {
    const { result } = renderHook(() => useReportViewport(FULL));
    const h = staticHistory(result.current, series, 10);
    expect(h.series).toBe(series);
    expect(h.domain).toEqual(FULL);
    expect(h.stripDomain).toEqual(FULL);
    expect([h.following, h.loading, h.error]).toEqual([false, false, false]);
    expect(h.rangeKey).not.toBe('custom');
  });

  it('slices the embedded series locally to the zoomed window and keeps the seek-bar silhouette whole', () => {
    const { result } = renderHook(() => useReportViewport(FULL));
    act(() => result.current.onChartDragSelect(120_000, 240_000));
    const h = staticHistory(result.current, series, 10);
    const ts = h.series[0].points.map(p => p.t);
    expect(Math.min(...ts)).toBe(110_000);
    expect(Math.max(...ts)).toBe(250_000);
    expect(h.silhouette[0].points).toHaveLength(61);
    expect(h.rangeKey).toBe('custom');
    expect(h.series[0].points.length).toBeLessThan(61);
    expect(h.domain).toEqual([120_000, 240_000]);
  });

  it('the reset control returns to the whole session', () => {
    const { result } = renderHook(() => useReportViewport(FULL));
    act(() => result.current.onChartDragSelect(120_000, 240_000));
    act(() => staticHistory(result.current, series, 10).setRange('30m'));
    expect(result.current.box).toEqual(FULL);
  });
});
