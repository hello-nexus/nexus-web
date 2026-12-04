import { fullItemsFromPreset } from './perfOverlayMetrics';
import type {
  PerfOverlayCatalogEntry, PerfOverlayLook, PerfOverlayPreset, PerfOverlayState,
} from '../../../api/perfOverlay';

export const CATALOG: PerfOverlayCatalogEntry[] = [
  { id: 'fps', group: 'fps', modes: ['number'], available: true },
  { id: 'fps.low1', group: 'fps', modes: ['number'], available: true },
  { id: 'frametime', group: 'fps', modes: ['graph', 'number'], available: true },
  { id: 'gpu.load', group: 'gpu', modes: ['number', 'bar', 'graph'], available: true },
  { id: 'gpu.temp', group: 'gpu', modes: ['number', 'graph'], available: true },
  { id: 'gpu.fan', group: 'gpu', modes: ['number'], available: false },
  { id: 'cpu.load', group: 'cpu', modes: ['number', 'bar', 'graph'], available: true },
  { id: 'ram.used', group: 'memory', modes: ['number', 'bar'], available: true },
  { id: 'system.time', group: 'system', modes: ['number'], available: true },
];

const baseLook: PerfOverlayLook = {
  layout: 'stacked',
  items: [
    { id: 'gpu.load', show: 'number', color: null, on: true },
    { id: 'gpu.temp', show: 'number', color: null, on: true },
    { id: 'cpu.load', show: 'number', color: null, on: true },
    { id: 'frametime', show: 'graph', color: null, on: true },
  ],
  valueColor: '#FF9F0A', labelColor: '#C7C7CC', outline: true,
  plate: false, plateOpacity: 60, plateColor: '#000000', thresholdColors: true, graphSize: 'medium',
};

export const PRESETS: PerfOverlayPreset[] = [
  { id: 'fps', builtIn: true, name: null, customized: false, config: { ...baseLook, items: [{ id: 'fps', show: 'number', color: null, on: true }] } },
  { id: 'frames', builtIn: true, name: null, customized: false, config: { ...baseLook, items: [{ id: 'fps', show: 'number', color: null, on: true }, { id: 'frametime', show: 'graph', color: null, on: true }] } },
  { id: 'strip', builtIn: true, name: null, customized: false, config: { ...baseLook, layout: 'strip', plate: true } },
  { id: 'standard', builtIn: true, name: null, customized: false, config: baseLook },
  { id: 'detailed', builtIn: true, name: null, customized: false, config: { ...baseLook, plate: true, plateOpacity: 70, graphSize: 'large' } },
  { id: 'u-1', builtIn: false, name: 'My strip', config: { ...baseLook, layout: 'strip' } },
];

/** The full list the service holds: the preset's own items on, every other catalog item off. */
const fullItems = () => fullItemsFromPreset(baseLook.items, CATALOG);

export const stateOf = (patch: Partial<PerfOverlayState> = {}): PerfOverlayState => ({
  supported: true, captureExclusionSupported: true, enabled: true,
  displayId: '', hideFromCapture: false, corner: 'top-left', offsetX: 0, offsetY: 0, scalePercent: 100,
  preset: 'standard',
  ...baseLook,
  items: fullItems(),
  catalog: CATALOG, presets: PRESETS,
  ...patch,
});
