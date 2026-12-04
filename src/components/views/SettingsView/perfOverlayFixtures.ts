import type {
  PerfOverlayItem, PerfOverlayLook, PerfOverlayMetricSource, PerfOverlayPreset, PerfOverlaySensorSource, PerfOverlaySources,
  PerfOverlayState,
} from '../../../api/perfOverlay';

export const metricItem = (id: string, metric: string, label: string, show: PerfOverlayItem['show'] = 'number'): PerfOverlayItem =>
  ({ id, label, metric, show, color: null });

export const SOURCES: PerfOverlaySources = {
  metrics: [
    { id: 'fps', group: 'fps', modes: ['number'], available: true },
    { id: 'frametime', group: 'fps', modes: ['graph', 'number'], available: true },
    { id: 'gpu.load', group: 'gpu', modes: ['number', 'bar', 'graph'], resolvedName: 'GPU Core', available: true },
    { id: 'gpu.temp', group: 'gpu', modes: ['number', 'graph'], resolvedName: 'GPU Core Temp', available: true },
    { id: 'gpu.fan', group: 'gpu', modes: ['number'], resolvedName: 'GPU Fan 1', available: true },
    { id: 'cpu.load', group: 'cpu', modes: ['number', 'bar', 'graph'], resolvedName: 'CPU Total', available: true },
    { id: 'ram.used', group: 'memory', modes: ['number', 'bar'], resolvedName: 'Memory Used', available: true },
    { id: 'system.time', group: 'system', modes: ['number'], available: true },
    { id: 'cpu.power', group: 'cpu', modes: ['number', 'graph'], resolvedName: null, available: false },
  ] satisfies PerfOverlayMetricSource[],
  sensors: [
    { id: 'gpu/0/fan/1', name: 'GPU Fan 1', type: 'Fan', hardware: 'NVIDIA RTX', hardwareType: 'gpu', unit: 'RPM', modes: ['number', 'graph'] },
    { id: 'gpu/0/fan/2', name: 'GPU Fan 2', type: 'Fan', hardware: 'NVIDIA RTX', hardwareType: 'gpu', unit: 'RPM', modes: ['number', 'graph'] },
    { id: 'gpu/0/temp/0', name: 'GPU Core Temp', type: 'Temperature', hardware: 'NVIDIA RTX', hardwareType: 'gpu', unit: '\u00B0C', modes: ['number', 'graph'] },
    { id: 'mb/fan/3', name: 'System Fan 3', type: 'Fan', hardware: 'Z790 Board', hardwareType: 'motherboard', unit: 'RPM', modes: ['number', 'graph'] },
    { id: 'ssd/0/temp/0', name: 'Drive Temp', type: 'Temperature', hardware: 'NVMe SSD', hardwareType: 'storage', unit: '\u00B0C', modes: ['number', 'graph'] },
    { id: 'ssd/0/load/0', name: 'Used Space', type: 'Load', hardware: 'NVMe SSD', hardwareType: 'storage', unit: '%', modes: ['number', 'bar', 'graph'] },
  ] satisfies PerfOverlaySensorSource[],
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
  plate: false, plateOpacity: 60, plateColor: '#000000', thresholdColors: true, graphSize: 'medium',
};

export const PRESETS: PerfOverlayPreset[] = [
  { id: 'fps', builtIn: true, name: null, config: { ...baseLook, items: [metricItem('i1', 'fps', 'FPS')] } },
  { id: 'frames', builtIn: true, name: null, config: { ...baseLook, items: [metricItem('i1', 'fps', 'FPS'), metricItem('i2', 'frametime', 'FPS', 'graph')] } },
  { id: 'strip', builtIn: true, name: null, config: { ...baseLook, layout: 'strip', plate: true } },
  { id: 'standard', builtIn: true, name: null, config: baseLook },
  { id: 'detailed', builtIn: true, name: null, config: { ...baseLook, plate: true, plateOpacity: 70, graphSize: 'large' } },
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
