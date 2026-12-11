import type { Vec3 } from './curvedWindow';

// How far, and how eagerly, the eye may travel. The display's frame rate makes large, fast shifts of the picture look
// rough, so the eye's motion is gained down, and the range it can reach is closed softly: near its edge the eye
// slows and settles, where a hard stop would show as a stutter.

export const VIEW_RANGE_YAW_DEG = 60;
export const VIEW_RANGE_PITCH_DEG = 45;
/** The share of the limit the eye moves freely within; the rest is the easing, so the range stays wide and only its outer edge is soft. */
const FREE_SHARE = 0.8;

/** `a` closed against `limit`: unchanged up to a share of it, then easing in asymptotically so it never quite arrives. */
export function softLimit(a: number, limit: number): number {
  const k = limit * FREE_SHARE;
  const m = Math.abs(a);
  if (m <= k) return a;
  return Math.sign(a) * (k + (limit - k) * Math.tanh((m - k) / (limit - k)));
}

export interface EyeShape {
  /** Scales the eye's angles about the display's normal; under 1 shifts the picture less for the same motion. */
  gain: number;
  /** Scales the angular range: 1 is the default range. */
  range: number;
}

const rad = (d: number) => (d * Math.PI) / 180;

/** The eye with its angles from the display's normal gained, then softly limited; the distance is kept. */
export function shapeEye(eye: Vec3, shape: EyeShape): Vec3 {
  const r = Math.hypot(eye.x, eye.y, eye.z);
  if (r < 1e-6 || eye.z <= 0) return eye;
  const yaw = Math.atan2(eye.x, eye.z);
  const pitch = Math.atan2(eye.y, Math.hypot(eye.x, eye.z));
  const y = softLimit(yaw * shape.gain, rad(VIEW_RANGE_YAW_DEG) * shape.range);
  const p = softLimit(pitch * shape.gain, rad(VIEW_RANGE_PITCH_DEG) * shape.range);
  return { x: r * Math.cos(p) * Math.sin(y), y: r * Math.sin(p), z: r * Math.cos(p) * Math.cos(y) };
}
