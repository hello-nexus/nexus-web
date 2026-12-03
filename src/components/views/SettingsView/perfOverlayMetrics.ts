import type { PerfOverlaySettings } from '../../../api/perfOverlay';

type MetricKey = 'showGpu' | 'showCpu' | 'showRam' | 'showFps' | 'showFrametime' | 'showClock' | 'showPower';

export interface PerfOverlayMetric {
  key: MetricKey;
  labelKey: string;
  descriptionKey?: string;
}

/** Every metric toggle, in display order. A future preset maps onto these keys in one place. */
export const PERF_OVERLAY_METRICS: readonly PerfOverlayMetric[] = [
  { key: 'showGpu', labelKey: 'settings.perfOverlay.metric.gpu' },
  { key: 'showCpu', labelKey: 'settings.perfOverlay.metric.cpu' },
  { key: 'showRam', labelKey: 'settings.perfOverlay.metric.ram' },
  { key: 'showFps', labelKey: 'settings.perfOverlay.metric.fps' },
  { key: 'showFrametime', labelKey: 'settings.perfOverlay.metric.frametime' },
  { key: 'showClock', labelKey: 'settings.perfOverlay.metric.clock', descriptionKey: 'settings.perfOverlay.metric.clockDescription' },
  { key: 'showPower', labelKey: 'settings.perfOverlay.metric.power', descriptionKey: 'settings.perfOverlay.metric.powerDescription' },
];

export const PERF_OVERLAY_SHORTCUT = 'Ctrl+Alt+F10';

export const PERF_OVERLAY_SCALE = { min: 50, max: 200, step: 5 } as const;

export const PERF_OVERLAY_INTERVALS: readonly PerfOverlaySettings['intervalMs'][] = [250, 500, 1000];

export const PERF_OVERLAY_CORNERS: ReadonlyArray<{ value: PerfOverlaySettings['corner']; labelKey: string }> = [
  { value: 'top-left', labelKey: 'settings.perfOverlay.position.topLeft' },
  { value: 'top-right', labelKey: 'settings.perfOverlay.position.topRight' },
  { value: 'bottom-left', labelKey: 'settings.perfOverlay.position.bottomLeft' },
  { value: 'bottom-right', labelKey: 'settings.perfOverlay.position.bottomRight' },
];

export const PERF_OVERLAY_SHOW: ReadonlyArray<{ value: PerfOverlaySettings['show']; labelKey: string }> = [
  { value: 'games', labelKey: 'settings.perfOverlay.show.games' },
  { value: 'always', labelKey: 'settings.perfOverlay.show.always' },
];
