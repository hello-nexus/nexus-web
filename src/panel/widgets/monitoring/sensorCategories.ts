import { isSmartStorageComponentId, type HardwareSensor, type SensorState } from '../../../hooks/useSensors';
import type { SensorExtras } from '../../../hooks/useSensorExtras';
import type { GpuComponent } from '../../../lib/gpuResolver';
import type { DeviceKey } from './perfSlots';
import { sensorTypeLabel } from './sensorTypeLabel';
import { batteryCaptionName } from '../batteries/batteriesData';

// Shared category set for both sensor pickers (monitoring widget + Tryx
// overlay) so the two can never list different devices.
export const SENSOR_CATEGORIES = ['quick', 'cpu', 'gpu', 'memory', 'motherboard', 'storage', 'network', 'fps'] as const;
export type SensorCategory = typeof SENSOR_CATEGORIES[number];

// Ids/types mirror WindowsFpsProvider's `fps/current` / `fps/frame-time`
// sensors exactly, so a picker built from this template resolves the same
// sensor once a real FPS capture starts.
export const FPS_SENSOR_TEMPLATE: HardwareSensor[] = [
  { id: 'fps/current', name: 'FPS', type: 'Framerate', value: 0, units: 'fps', formatted: '0fps', parent: { id: 'fps', name: 'FPS' } },
  { id: 'fps/frame-time', name: 'Frame Time', type: 'FrameTime', value: 0, units: 'ms', formatted: '0.0ms', parent: { id: 'fps', name: 'FPS' } },
];

/**
 * Sensor list for one picker category. `sensorsForCategory` is the single
 * source both MonitoringSettings and the Tryx overlay picker resolve
 * against, so they can't drift into different sensor sets.
 */
export function sensorsForCategory(
  category: SensorCategory,
  sensors: SensorState,
  networkSensors: HardwareSensor[],
  fpsSensors: HardwareSensor[],
): HardwareSensor[] {
  switch (category) {
    case 'quick': return sensors.summary;
    case 'cpu': return sensors.cpu;
    case 'gpu': return sensors.gpu;
    case 'memory': return sensors.memory;
    case 'motherboard': return sensors.motherboard;
    case 'storage': return sensors.storageSensors;
    case 'network': return networkSensors;
    case 'fps': return fpsSensors.length ? fpsSensors : FPS_SENSOR_TEMPLATE;
  }
}

// ── Widget-only categories ──────────────────────────────────────────────────
// Not part of SENSOR_CATEGORIES/SensorCategory above: the Tryx overlay picker
// (TRYX_SENSOR_GROUPS in tryxOverlayUtils.ts) is that set plus its own clock
// pseudo-device, and must never offer the iGPU, SSD SMART or the extras-topic device groups (see
// useSensors.storageSensors and useSensorExtras for why).

/**
 * Discrete cards other than the primary one, recognised by sensor id (ids are
 * unique across GPUs, so two identically named cards still split). Unlike
 * `igpuComponents` this follows the preferred-GPU setting: flipping it swaps
 * which card is "GPU" and which "GPU 2", so a gpu2 slot keyed by the old
 * second card's id falls back to a same-named sensor on the new one. Offered
 * as one "GPU 2" category: with three or more discrete cards their sensors
 * share the list under bare names, the known limit. Empty on every box with
 * at most one discrete card. Widget-only for the same reason as
 * `igpuComponents`.
 */
export function gpu2Components(sensors: SensorState): GpuComponent[] {
  const primaryIds = new Set(sensors.gpu.map(s => s.id));
  return sensors.gpuComponents.filter(g => !g.integrated && !g.sensors.some(s => primaryIds.has(s.id)));
}

/** Flattened sensors of `gpu2Components`. */
export function gpu2Sensors(sensors: SensorState): HardwareSensor[] {
  return gpu2Components(sensors).flatMap(g => g.sensors);
}

/**
 * The integrated GPU(s), offered only beside a discrete card: on an iGPU-only
 * box the 'gpu' category already is the iGPU, so this is empty and the picker
 * hides the category rather than listing one card twice. Not "the GPUs other
 * than the primary": with the iGPU picked as preferred GPU on a dual box both
 * categories show it, and an 'igpu' slot keeps resolving instead of blanking.
 * Widget-only: the Tryx overlay and the deck resolve sensors service-side,
 * where only "gpu" (every card flattened) exists as a category.
 */
export function igpuComponents(sensors: SensorState): GpuComponent[] {
  const gpus = sensors.gpuComponents;
  if (!gpus.some(g => !g.integrated)) return [];
  return gpus.filter(g => g.integrated);
}

/** Flattened sensors of `igpuComponents`. */
export function igpuSensors(sensors: SensorState): HardwareSensor[] {
  return igpuComponents(sensors).flatMap(g => g.sensors);
}

/**
 * Display name of a storage sensor with its drive in front ("C: Used",
 * "Games (D:) Free"). Every drive reports the same Used / Free / Usage names,
 * so without the drive the picker and the widget caption cannot tell them
 * apart. The service names a component "<volume> (<mount>)" on Windows and the
 * bare volume label elsewhere, so the mount (the sensor's parent) is appended
 * when the component name does not already carry it.
 */
export function storageSensorLabel(sensors: SensorState, sensor: HardwareSensor): string {
  const component = Object.entries(sensors.storageComponents)
    .find(([id, c]) => !isSmartStorageComponentId(id) && c.sensors?.some(s => s.id === sensor.id))?.[1];
  return driveSensorLabel(component?.name ?? '', sensor.parent?.name ?? '', sensor.name);
}

/** `storageSensorLabel` from its parts, for a caller that has the drive's name and mount but not the live sensor state. */
export function driveSensorLabel(componentName: string, mount: string, sensorName: string): string {
  const base = componentName || mount;
  if (!base) return sensorName;
  const drive = mount && !base.includes(mount) ? `${base} (${mount})` : base;
  return `${drive} ${sensorName}`;
}

/** Name a sensor's caption/option is derived from: drive-qualified for storage, device-named and translated for a peripheral battery, the plain name elsewhere. */
export function sensorCaptionName(device: DeviceKey, sensors: SensorState, sensor: HardwareSensor | undefined, t?: (key: string) => string): string | undefined {
  if (!sensor) return undefined;
  if (device === 'storage') return storageSensorLabel(sensors, sensor);
  return (t && batteryCaptionName(sensor, t)) || sensor.name;
}

/** Flattened sensors from every smart/*-keyed storage component. */
export function smartStorageSensors(sensors: SensorState): HardwareSensor[] {
  return Object.entries(sensors.storageComponents)
    .filter(([id]) => isSmartStorageComponentId(id))
    .flatMap(([, component]) => component.sensors ?? []);
}

/**
 * Picker label of a SMART sensor with its drive in front ("Samsung SSD 990 PRO 2TB: Data Written (24 h) (Data)").
 * Every drive reports the same derived sensor names, so without the drive a multi-drive box lists identical options.
 * `drive` already carries a position suffix when two drives share a model name (see smartSensorDrive).
 */
export function smartSensorOptionLabel(drive: string | undefined, bareName: string, type: string, t?: (key: string) => string): string {
  const label = `${bareName} (${sensorTypeLabel(type, t)})`;
  return drive ? `${drive}: ${label}` : label;
}

/**
 * Drive name of a SMART sensor: its component's name, else the sensor's parent. Drives of one model share a name,
 * so each gets a "(n)" suffix, its position among the same-named SMART components in component id order.
 */
export function smartSensorDrive(sensors: SensorState, sensor: HardwareSensor): string | undefined {
  const smart = Object.entries(sensors.storageComponents)
    .filter(([id]) => isSmartStorageComponentId(id))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  const found = smart.find(([, c]) => c.sensors?.some(s => s.id === sensor.id));
  const name = found?.[1].name;
  if (!name) return sensor.parent?.name || undefined;
  const twins = smart.filter(([, c]) => c.name === name);
  return twins.length > 1 ? `${name} (${twins.findIndex(([id]) => id === found[0]) + 1})` : name;
}

/** The name an iCUE LINK QX probe carried before it was a fan sensor, as its current one; any other text unchanged. */
export function currentFanProbeName(name: string): string {
  const match = /^iCUE LINK QX RGB probe \((.*)\)$/.exec(name);
  return match ? `QX fan (${match[1]})` : name;
}

/**
 * Fan probes were saved under 'cooler' before they had a category of their own. A saved cooler key
 * (id, or the old name) that names one resolves through 'fanSensors'; no data migration.
 * Returns the category to read the key from.
 */
export function fanProbeAlias(device: DeviceKey, sensorKey: string, extras: SensorExtras): DeviceKey {
  if (device !== 'cooler' || !sensorKey) return device;
  const fans = extras.fanSensors.flatMap(c => c.sensors ?? []);
  const current = currentFanProbeName(sensorKey);
  return fans.some(s => s.id === sensorKey || s.name === current) ? 'fanSensors' : device;
}

/** Flattened sensors for one extras-topic device category; [] for any other device. */
export function extrasSensorsForDevice(device: DeviceKey, extras: SensorExtras): HardwareSensor[] {
  switch (device) {
    case 'memoryModule': return extras.memoryModules.flatMap(c => c.sensors ?? []);
    case 'battery': return extras.batteries.flatMap(c => c.sensors ?? []);
    case 'cooler': return extras.coolers.flatMap(c => c.sensors ?? []);
    case 'fanSensors': return extras.fanSensors.flatMap(c => c.sensors ?? []);
    case 'psu': return extras.psus.flatMap(c => c.sensors ?? []);
    case 'embeddedController': return extras.embeddedControllers.flatMap(c => c.sensors ?? []);
    default: return [];
  }
}
