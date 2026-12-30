import { type LightingDevice } from '../../../../api/lighting';
import type { LightingMode } from '../../../../types/lighting';
import { modeBlockedBySavedColors } from './savedColorsOnly';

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
  // The MK11 streams under the service's per-model lighting rate cap.
  if (device.id.startsWith('ibp:mk11-keyboard:')) return 'lighting.devices.partialStreaming';
  if (device.lightingStopsVolumeDial) return 'lighting.devices.volumeDialOff';
  return null;
}

/** True when a static-only device is showing an animated look, paused. `mode` is the card's effective mode, 'none' while lighting is off. */
export function showsPausedAnimation(device: LightingDevice, mode: LightingMode): boolean {
  return device.staticOnly === true && device.controlled !== false && device.ledsOn && modeBlockedBySavedColors(mode);
}
