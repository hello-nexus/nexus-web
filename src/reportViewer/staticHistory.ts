import { useCallback, useMemo, useRef, useState } from 'react';
import type { MetricHistorySeries } from '../api/monitoringHistory';
import { MIN_BOX_WINDOW_MS } from '../components/common/TimelineBrush/timelineBrushUtils';
import type { UseMetricHistoryResult } from '../hooks/useMetricHistory';
import { zoomBoxAround } from '../panel/widgets/monitoring/page/metricHistoryHelpers';

export interface ReportViewport {
  /** The whole session: the seek bar's track and the furthest zoom-out. */
  full: [number, number];
  /** The window the charts plot. */
  box: [number, number];
  dragging: boolean;
  generation: number;
  onBrushChange: (from: number, to: number, phase: 'drag' | 'end') => void;
  onChartDragSelect: (from: number, to: number) => void;
  onChartWheelZoom: (anchorT: number, factor: number) => boolean;
  reset: () => void;
}

/** Clamps [from, to] inside the full span at no less than the Monitoring page's own minimum window (the whole span when it is shorter). */
export function clampBox(from: number, to: number, full: readonly [number, number]): [number, number] {
  const span = full[1] - full[0];
  const width = Math.min(span, Math.max(MIN_BOX_WINDOW_MS, to - from));
  const start = Math.min(Math.max(from, full[0]), full[1] - width);
  return [start, start + width];
}

/**
 * The seek bar and zoom state for the report's Monitoring tabs: the same box-inside-a-strip model as the
 * page, with the strip fixed at the session. Zoom out stops at the whole session.
 */
export function useReportViewport(full: [number, number]): ReportViewport {
  const [box, setBox] = useState<[number, number]>(full);
  const [dragging, setDragging] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [fullFrom, fullTo] = full;

  // The latest box, so a burst of wheel notches compounds and each can say synchronously whether it moved.
  const boxRef = useRef<[number, number]>(full);
  const set = useCallback((next: [number, number]) => {
    boxRef.current = next;
    setBox(prev => (prev[0] === next[0] && prev[1] === next[1] ? prev : next));
  }, []);
  const onBrushChange = useCallback((from: number, to: number, phase: 'drag' | 'end') => {
    set(clampBox(from, to, [fullFrom, fullTo]));
    setDragging(phase === 'drag');
    if (phase === 'end') setGeneration(g => g + 1);
  }, [set, fullFrom, fullTo]);
  const onChartDragSelect = useCallback((from: number, to: number) => {
    set(clampBox(Math.min(from, to), Math.max(from, to), [fullFrom, fullTo]));
    setGeneration(g => g + 1);
  }, [set, fullFrom, fullTo]);
  const onChartWheelZoom = useCallback((anchorT: number, factor: number) => {
    const prev = boxRef.current;
    const next = zoomBoxAround(prev[0], prev[1], fullFrom, fullTo, anchorT, factor);
    if (next[0] === prev[0] && next[1] === prev[1]) return false;
    set(next);
    return true;
  }, [set, fullFrom, fullTo]);
  const reset = useCallback(() => {
    set([fullFrom, fullTo]);
    setDragging(false);
    setGeneration(g => g + 1);
  }, [set, fullFrom, fullTo]);

  return useMemo(
    () => ({ full: [fullFrom, fullTo], box, dragging, generation, onBrushChange, onChartDragSelect, onChartWheelZoom, reset }),
    [fullFrom, fullTo, box, dragging, generation, onBrushChange, onChartDragSelect, onChartWheelZoom, reset],
  );
}

const noop = () => {};

/** The points inside [from, to] plus the one beyond each edge, whatever the series' own spacing, so lines reach the edges. */
function slicePoints<T extends { t: number }>(points: readonly T[], from: number, to: number): T[] {
  let start = points.findIndex(p => p.t >= from);
  if (start === -1) start = points.length;
  let end = points.length;
  while (end > 0 && points[end - 1].t > to) end--;
  return points.slice(Math.max(0, start - 1), Math.min(points.length, end + 1));
}

/**
 * The Monitoring page's history result served from the embedded series: the box slices the series locally,
 * and the seek bar's silhouette is the whole session.
 * The shared history section reads only these fields, so it draws what the page would for this window.
 */
export function staticHistory(viewport: ReportViewport, series: MetricHistorySeries[], stepSeconds: number | null): UseMetricHistoryResult {
  const [from, to] = viewport.box;
  const zoomed = from !== viewport.full[0] || to !== viewport.full[1];
  return {
    silhouette: series,
    series: zoomed ? series.map(s => ({ ...s, points: slicePoints(s.points, from, to) })) : series,
    domain: viewport.box,
    stripDomain: viewport.full,
    rangeKey: zoomed ? 'custom' : '30m',
    lastPresetKey: '30m',
    following: false,
    dragging: viewport.dragging,
    loading: false,
    error: false,
    mocked: false,
    supported: true,
    retentionDays: 0,
    retentionKnown: true,
    stepSeconds,
    viewportGeneration: viewport.generation,
    setRange: viewport.reset,
    onBrushChange: viewport.onBrushChange,
    onChartDragSelect: viewport.onChartDragSelect,
    onChartWheelZoom: viewport.onChartWheelZoom,
    detach: noop,
    backToLive: noop,
    retry: noop,
  };
}
