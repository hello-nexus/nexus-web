import { fetchService, putService } from './service';

export type MsiMysticLightEffectId = 'off' | 'wave' | 'steady' | 'flame' | 'lightning' | 'meteor';

export interface MsiMysticLightEffectInfo {
  id: MsiMysticLightEffectId;
  colors: number;
  hasSpeed: boolean;
  hasBrightness: boolean;
  hasRainbow: boolean;
  hasDirection: boolean;
}

export interface MsiMysticLightLighting {
  connected: boolean;
  nexusControl: boolean;
  effect: MsiMysticLightEffectId | null;
  colors: string[];
  speed: number;
  brightness: number;
  rainbow: boolean;
  direction: 0 | 1;
  effects: MsiMysticLightEffectInfo[];
}

export interface MsiMysticLightLightingPatch {
  effect?: MsiMysticLightEffectId;
  colors?: string[];
  speed?: number;
  brightness?: number;
  rainbow?: boolean;
  direction?: 0 | 1;
}

export function getMsiMysticLightLighting(): Promise<MsiMysticLightLighting | null> {
  return fetchService<MsiMysticLightLighting>('/devices/msi-mystic-light/lighting');
}

export function setMsiMysticLightLighting(
  patch: MsiMysticLightLightingPatch,
): Promise<MsiMysticLightLighting | null> {
  return putService<MsiMysticLightLighting>('/devices/msi-mystic-light/lighting', patch);
}
