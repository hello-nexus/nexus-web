import type { HardwareSensor } from '../../../hooks/useSensors';
import type { PerfOverlayItem, PerfOverlaySources } from '../../../api/perfOverlay';
import type { SensorOption } from '../../../panel/widgets/monitoring/sensorPicker';
import { findSensor, sensorOf } from './perfOverlayMetrics';

/**
 * The monitoring picker's categories whose sensors are the hardware list's own, with the same ids the overlay stores.
 * The others (network totals, SMART, cooler and the like) are built from other data and are not offered.
 */
export const PICKER_CATEGORIES = ['cpu', 'gpu', 'memory', 'motherboard', 'storage'] as const;

const METRIC_GROUP_CATEGORY: Record<string, string> = { gpu: 'gpu', cpu: 'cpu', memory: 'memory' };

/** The category a metric's own sensors belong to, so its picker opens on the right one. */
export const categoryForMetricGroup = (group: string | undefined): string => (group ? METRIC_GROUP_CATEGORY[group] : undefined) ?? 'cpu';

/** The category whose sensor list holds `sensorId`; null when none of the offered categories do. */
export function categoryOfSensorId(sensorId: string, listFor: (category: string) => readonly SensorOption[]): string | null {
  return PICKER_CATEGORIES.find(c => listFor(c).some(o => o.value === sensorId)) ?? null;
}

/**
 * The service's sensor id for a picker choice. The picker and the service read the same hardware list, so the ids
 * normally match; a choice the service does not list is matched by its hardware and sensor name, and refused
 * (null) when that finds nothing.
 */
export function serviceSensorId(
  chosenId: string, resolved: Pick<HardwareSensor, 'name' | 'type' | 'parent'> | undefined, sources: PerfOverlaySources | null,
): string | null {
  if (!sources) return null;
  if (findSensor(sources, chosenId)) return chosenId;
  if (!resolved) return null;
  const hardware = sources.hardware.find(h => h.name.trim().toLowerCase() === resolved.parent.name.trim().toLowerCase());
  const byName = hardware?.sensors.find(s => s.name === resolved.name && s.type.toLowerCase() === resolved.type.toLowerCase());
  return byName?.id ?? null;
}

/** The picker props that describe an item: its category, the stored sensor id and the sensor types it may point at. */
export function pickerStateFor(item: PerfOverlayItem, sources: PerfOverlaySources | null, listFor: (category: string) => readonly SensorOption[]): { category: string; sensor: string } {
  const sensor = sensorOf(item);
  if (sensor !== null) return { category: categoryOfSensorId(sensor, listFor) ?? 'cpu', sensor };
  const group = sources ? [...sources.frame, ...sources.metrics].find(m => m.metric === item.metric)?.group : undefined;
  return { category: categoryForMetricGroup(group), sensor: '' };
}
