import type {
  PerfOverlayItem, PerfOverlayLook, PerfOverlayMetricSource, PerfOverlayPreset, PerfOverlaySources,
  PerfOverlayState,
} from '../../../api/perfOverlay';

export const metricItem = (id: string, metric: string, label: string, show: PerfOverlayItem['show'] = 'number'): PerfOverlayItem =>
  ({ id, label, metric, show, color: null });

const metricSource = (metric: string, group: string, modes: PerfOverlayMetricSource['modes'], resolvedName: string | null = null, available = true): PerfOverlayMetricSource =>
  ({ metric, name: metric, group, unit: '', modes, available, resolvedName });

export const SOURCES: PerfOverlaySources = {
  frame: [
    metricSource('fps', 'fps', ['number']),
    metricSource('frametime', 'fps', ['graph', 'number']),
  ],
  metrics: [
    metricSource('gpu.load', 'gpu', ['number', 'bar', 'graph'], 'GPU Core'),
    metricSource('gpu.temp', 'gpu', ['number', 'graph'], 'GPU Core Temp'),
    metricSource('gpu.fan', 'gpu', ['number'], 'GPU Fan 1'),
    metricSource('cpu.load', 'cpu', ['number', 'bar', 'graph'], 'CPU Total'),
    metricSource('ram.used', 'memory', ['number', 'bar'], 'Memory Used'),
    metricSource('system.time', 'system', ['number']),
    metricSource('cpu.power', 'cpu', ['number', 'graph'], null, false),
  ],
  hardware: [
    {
      id: 'gpu/0', name: 'NVIDIA RTX', kind: 'gpu', group: 'GPU',
      sensors: [
        { id: 'gpu/0/fan/1', name: 'GPU Fan 1', type: 'Fan', unit: 'RPM', modes: ['number', 'graph'] },
        { id: 'gpu/0/fan/2', name: 'GPU Fan 2', type: 'Fan', unit: 'RPM', modes: ['number', 'graph'] },
        { id: 'gpu/0/temp/0', name: 'GPU Core Temp', type: 'Temperature', unit: '\u00B0C', modes: ['number', 'graph'] },
      ],
    },
    {
      id: 'mb', name: 'Z790 Board', kind: 'motherboard', group: 'MB',
      sensors: [{ id: 'mb/fan/3', name: 'System Fan 3', type: 'Fan', unit: 'RPM', modes: ['number', 'graph'] }],
    },
    {
      id: 'ssd/0', name: 'NVMe SSD', kind: 'storage', group: 'DISK',
      sensors: [
        { id: 'ssd/0/temp/0', name: 'Drive Temp', type: 'Temperature', unit: '\u00B0C', modes: ['number', 'graph'] },
        { id: 'ssd/0/load/0', name: 'Used Space', type: 'Load', unit: '%', modes: ['number', 'bar', 'graph'] },
      ],
    },
  ],
};

const baseLook: PerfOverlayLook = {
  layout: 'stacked',
  items: [
    metricItem('i1', 'gpu.load', 'GPU'),
    metricItem('i2', 'gpu.temp', 'GPU'),
    metricItem('i3', 'cpu.load', 'CPU'),
    metricItem('i4', 'frametime', 'FPS', 'graph'),
  ],
  valueColor: '#FF9F0A', labelColor: '#C7C7CC', outline: true,
  plateOpacity: 0, thresholdColors: true, graphSize: 'medium',
};

export const PRESETS: PerfOverlayPreset[] = [
  { id: 'fps', builtIn: true, name: null, config: { ...baseLook, items: [metricItem('i1', 'fps', 'FPS')] } },
  { id: 'frames', builtIn: true, name: null, config: { ...baseLook, items: [metricItem('i1', 'fps', 'FPS'), metricItem('i2', 'frametime', 'FPS', 'graph')] } },
  { id: 'strip', builtIn: true, name: null, config: { ...baseLook, layout: 'strip', plateOpacity: 60 } },
  { id: 'standard', builtIn: true, name: null, config: baseLook },
  { id: 'detailed', builtIn: true, name: null, config: { ...baseLook, plateOpacity: 70, graphSize: 'large' } },
  { id: 'u-1', builtIn: false, name: 'My strip', config: { ...baseLook, layout: 'strip' } },
];

export const stateOf = (patch: Partial<PerfOverlayState> = {}): PerfOverlayState => ({
  supported: true, captureExclusionSupported: true, enabled: true,
  displayId: '', hideFromCapture: false, corner: 'top-left', offsetX: 0, offsetY: 0, scalePercent: 100,
  preset: 'standard',
  ...baseLook,
  items: baseLook.items.map(i => ({ ...i })),
  resettable: { data: false, look: false, position: false },
  presets: PRESETS,
  ...patch,
});
