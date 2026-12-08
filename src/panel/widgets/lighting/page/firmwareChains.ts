// Wired and wireless Lian Li chains that can play a stored animation instead of the engine's frames.

import { LIANLI_FLEX_CHANNEL_PREFIX } from '../../../../api/lianli-flex';

export const WIRELESS_DEVICE_PREFIX = 'lianli-wireless:';

/** Lighting device ids of the chains not following the Lighting page. */
export function presetDeviceIds(prefix: string, chains: readonly { mac: string; mode: string }[]): string[] {
  return chains.filter(c => c.mode !== 'custom').map(c => `${prefix}${c.mac}`);
}

/** Which family a firmware-owned lighting device id belongs to, with its unit MAC. */
export function presetTarget(deviceId: string): { family: 'wireless' | 'flex'; mac: string } | null {
  if (deviceId.startsWith(WIRELESS_DEVICE_PREFIX)) return { family: 'wireless', mac: deviceId.slice(WIRELESS_DEVICE_PREFIX.length) };
  if (deviceId.startsWith(LIANLI_FLEX_CHANNEL_PREFIX)) return { family: 'flex', mac: deviceId.slice(LIANLI_FLEX_CHANNEL_PREFIX.length) };
  return null;
}

/**
 * Chains that carry a catalog of built-in effects, by lighting device id, with the mode each plays:
 * "custom" while it follows the Lighting page, "perLane", or an effect key of its catalog. A mode the
 * catalog does not list (stale on the service) is null, so no effect name is shown for it. A chain with no catalog is absent.
 */
export function effectChainModes(prefix: string, chains: readonly { mac: string; mode: string; modes: readonly { key: string }[] }[]): Map<string, string | null> {
  return new Map(chains.filter(c => c.modes.length > 0).map(c => [
    `${prefix}${c.mac}`,
    c.mode === 'custom' || c.mode === 'perLane' || c.modes.some(m => m.key === c.mode) ? c.mode : null,
  ]));
}
