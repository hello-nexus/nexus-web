// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { LightingDevice } from '../../../../api/lighting';
import { lightingDeviceNoticeKey, showsPausedAnimation } from './lightingDeviceNotices';

const dev = (id: string): LightingDevice => ({ id } as LightingDevice);

describe('lightingDeviceNoticeKey', () => {
  it('returns the partial-streaming notice for Lian Li hubs, the HydroShift II ring Kraken zones and the MK11', () => {
    for (const id of ['lianli-wireless:998D1DE566E1:inner', 'lianli-flex:AA11:up', 'lianli-flex:BB22:inner', 'lianli-wireless:64F271E566E1:z0', 'lianli:port0', 'lianli:port2:inner', 'nzxt-kraken:abc', 'lianli-hydroshift2:ring', 'ibp:mk11-keyboard:M11:leds']) {
      expect(lightingDeviceNoticeKey(dev(id))).toBe('lighting.devices.partialStreaming');
    }
  });

  it('says the volume dial stops on a keyboard the service flags, whether Nexus controls it or not', () => {
    const keyboard = { ...dev('openrgb-s-K70'), lightingStopsVolumeDial: true };
    expect(lightingDeviceNoticeKey({ ...keyboard, controlled: false })).toBe('lighting.devices.volumeDialOff');
    expect(lightingDeviceNoticeKey({ ...keyboard, controlled: true })).toBe('lighting.devices.volumeDialOff');
  });

  it('returns null for controllers that stream every frame', () => {
    for (const id of ['openrgb-0', 'hue:bridge:rid:7', 'np50:abc', 'ibp:mek4-keyboard:MEK1:leds', 'ibp:km7-keyboard:KB1:leds']) {
      expect(lightingDeviceNoticeKey(dev(id))).toBeNull();
    }
  });
});

describe('showsPausedAnimation', () => {
  const mek4 = { ...dev('ibp:mek4-keyboard:MEK1:leds'), staticOnly: true, ledsOn: true };

  it('is true for a static-only device on an animated, mirrored or media look', () => {
    for (const mode of ['animate', 'screen', 'gif'] as const) expect(showsPausedAnimation(mek4, mode)).toBe(true);
  });

  it('is false for a static look and for lighting off', () => {
    expect(showsPausedAnimation(mek4, 'static')).toBe(false);
    expect(showsPausedAnimation(mek4, 'none')).toBe(false);
    expect(showsPausedAnimation({ ...mek4, ledsOn: false }, 'animate')).toBe(false);
    expect(showsPausedAnimation({ ...mek4, controlled: false }, 'animate')).toBe(false);
  });

  it('is false for a device that streams animation', () => {
    expect(showsPausedAnimation({ ...mek4, staticOnly: false }, 'animate')).toBe(false);
    expect(showsPausedAnimation({ ...mek4, staticOnly: undefined }, 'animate')).toBe(false);
  });
});
