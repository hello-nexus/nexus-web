import type { PanelConfigValue } from '../../types';
import type { ArcMount } from './curvedWindow';
import { ARC_SCENE_IDS, DEFAULT_ARC_SCENE, type ArcSceneId } from './sceneIds';

/** How the curve's axis is chosen: Automatic follows the panel's shape, since the display bends along its long side. */
export type ArcMountSetting = 'auto' | ArcMount;

export interface ArcWindowConfig {
  mount: ArcMountSetting;
  /** Total bend of the display in degrees. */
  curveDeg: number;
  /** Eye offset from the display center, inches. */
  povX: number;
  povY: number;
  /** Eye distance from the display, inches. */
  povDist: number;
  /** How far the walls of the opening run back behind the display, inches. */
  revealIn: number;
  /** Dev tools only: the phone's attitude drives the eye whenever its stream is reachable. */
  followPhone: boolean;
  scene: ArcSceneId;
  /** Scales how far the eye moves for a given phone motion. */
  motionStrength: number;
  /** Scales the angular range the eye can reach. */
  viewRange: number;
}

export const ARC_WINDOW_DEFAULTS: ArcWindowConfig = { mount: 'auto', curveDeg: 90, povX: 0, povY: 0, povDist: 12, revealIn: 0.35, followPhone: true, scene: DEFAULT_ARC_SCENE, motionStrength: 0.7, viewRange: 1 };

export const POV_OFFSET_LIMIT_IN = 4;
// Looking much above or below the horizon leaves only sky or water, so the eye's height moves less than its side.
export const POV_HEIGHT_LIMIT_IN = 2.5;
export const POV_DIST_RANGE = { min: 5, max: 30 } as const;
export const REVEAL_RANGE = { min: 0.05, max: 0.5 } as const;
export const MOTION_STRENGTH_RANGE = { min: 0.2, max: 1 } as const;
export const VIEW_RANGE_RANGE = { min: 0.5, max: 1.2 } as const;
export const CURVE_RANGE = { min: 10, max: 120 } as const;

/** The mount the tile calls for: the display bends along its long side, so a tall tile is vertical and a wide one horizontal, unless a mount is set. */
export function resolveMount(setting: ArcMountSetting, aspect: number): ArcMount {
  if (setting !== 'auto') return setting;
  return aspect >= 1 ? 'horizontal' : 'vertical';
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function num(v: PanelConfigValue | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** The widget's settings with every field in range, so a stale or hand-edited config never breaks the view. */
export function readArcWindowConfig(config: Record<string, PanelConfigValue> | undefined): ArcWindowConfig {
  const d = ARC_WINDOW_DEFAULTS;
  return {
    mount: config?.mount === 'horizontal' || config?.mount === 'vertical' ? config.mount : 'auto',
    curveDeg: clamp(num(config?.curveDeg, d.curveDeg), CURVE_RANGE.min, CURVE_RANGE.max),
    povX: clamp(num(config?.povX, d.povX), -POV_OFFSET_LIMIT_IN, POV_OFFSET_LIMIT_IN),
    povY: clamp(num(config?.povY, d.povY), -POV_HEIGHT_LIMIT_IN, POV_HEIGHT_LIMIT_IN),
    povDist: clamp(num(config?.povDist, d.povDist), POV_DIST_RANGE.min, POV_DIST_RANGE.max),
    revealIn: clamp(num(config?.revealIn, d.revealIn), REVEAL_RANGE.min, REVEAL_RANGE.max),
    followPhone: config?.followPhone !== false,
    scene: ARC_SCENE_IDS.find(id => id === config?.scene) ?? DEFAULT_ARC_SCENE,
    motionStrength: clamp(num(config?.motionStrength, d.motionStrength), MOTION_STRENGTH_RANGE.min, MOTION_STRENGTH_RANGE.max),
    viewRange: clamp(num(config?.viewRange, d.viewRange), VIEW_RANGE_RANGE.min, VIEW_RANGE_RANGE.max),
  };
}

/** The config patch that puts the eye back where it starts. */
export function resetViewPatch(): Record<string, PanelConfigValue> {
  const d = ARC_WINDOW_DEFAULTS;
  return { povX: d.povX, povY: d.povY, povDist: d.povDist };
}

/**
 * The eye after a drag of (dxPx, dyPx) on a tile `tileWidthPx` wide that shows a display `widthIn` wide.
 * Dragging right moves the eye right and dragging up moves it up, as if the head followed the hand.
 */
export function dragEye(cfg: Pick<ArcWindowConfig, 'povX' | 'povY'>, dxPx: number, dyPx: number, tileWidthPx: number, widthIn: number): { povX: number; povY: number } {
  const inchesPerPx = tileWidthPx > 0 ? widthIn / tileWidthPx : 0;
  return {
    povX: clamp(cfg.povX + dxPx * inchesPerPx, -POV_OFFSET_LIMIT_IN, POV_OFFSET_LIMIT_IN),
    povY: clamp(cfg.povY - dyPx * inchesPerPx, -POV_HEIGHT_LIMIT_IN, POV_HEIGHT_LIMIT_IN),
  };
}

/** An eye offset held inside the range the curtain and the drag can reach. */
export function clampPov(povX: number, povY: number): { povX: number; povY: number } {
  return { povX: clamp(povX, -POV_OFFSET_LIMIT_IN, POV_OFFSET_LIMIT_IN), povY: clamp(povY, -POV_HEIGHT_LIMIT_IN, POV_HEIGHT_LIMIT_IN) };
}

/** The eye distance after a wheel notch; scrolling down moves the eye away. */
export function zoomEye(dist: number, wheelDeltaY: number): number {
  return clamp(dist * Math.exp(wheelDeltaY * 0.0015), POV_DIST_RANGE.min, POV_DIST_RANGE.max);
}
