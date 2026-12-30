import { type LightingDevice } from '../../../../api/lighting';

/**
 * Controller-level advisory surfaced as an (i) on a device card or its
 * controller group header. Returns the i18n key for the notice, or null when
 * the device has none. Add a case when a device needs a hover notice.
 */
export function lightingDeviceNoticeKey(device: LightingDevice): string | null {
  // Every streamed frame crosses the radio, which cannot carry the full engine rate.
  if (device.id.startsWith('lianli-wireless:')) return 'lighting.devices.partialStreaming';
  if (device.id.startsWith('lianli-flex:')) return 'lighting.devices.partialStreaming';
  // The wired Uni Hub shows a streamed frame only through per-channel commits, far slower than the engine rate.
  if (device.id.startsWith('lianli:')) return 'lighting.devices.partialStreaming';
  // The Kraken shares one HID pipe between its LEDs, its telemetry and its LCD.
  if (device.id.startsWith('nzxt-kraken:')) return 'lighting.devices.partialStreaming';
  // The HydroShift II ring plays an uploaded loop; each upload stalls the pump-head screen.
  if (device.id.startsWith('lianli-hydroshift2:')) return 'lighting.devices.partialStreaming';
  // The MEK 4 drops keystrokes above the service's per-model lighting rate cap; the MK11 starts at the same cap.
  if (device.id.startsWith('ibp:mek4-keyboard:')) return 'lighting.devices.partialStreaming';
  if (device.id.startsWith('ibp:mk11-keyboard:')) return 'lighting.devices.partialStreaming';
  if (device.lightingStopsVolumeDial) return 'lighting.devices.volumeDialOff';
  return null;
}
