import type { Vec3 } from './curvedWindow';

// A phone's attitude, relayed on the Mac, drives the eye. The contract: WebSocket messages (or, as the fallback,
// Server-Sent Events) whose data is {"seq":n,"ts":<ms>,"q":[x,y,z,w]}, q being the phone attitude relative to a "straight on" reference, in the
// display frame (x right, y up, z out of the display toward the viewer). Identity puts the eye on the display
// center's normal; the eye sits at rotate(q, (0, 0, distance)), so roll about the camera axis moves nothing.

/** The service's CSP allows ws: but not a plain http connection, so the WebSocket is the way in from the real panel page. */
export const POSE_WS_URL = 'ws://127.0.0.1:47902/pose';
/** Only reachable from a page without a CSP, such as the vite dev server. */
export const POSE_SSE_URL = 'http://127.0.0.1:47901/pose-stream';
/** Without a frame for this long the stream counts as dropped. */
export const POSE_STALE_MS = 3000;
/** Light smoothing while the phone drives the eye; short enough that it adds no visible lag. */
export const POSE_SMOOTH_MS = 70;
/** How slowly the eye eases back to the saved point of view once the stream drops. */
export const POSE_RETURN_MS = 900;
/** Beyond this angle off the display's normal the eye is held, since the display cannot be seen from the side. */
export const POSE_MAX_OFF_AXIS_RAD = (62 * Math.PI) / 180;

export type Quat = readonly [number, number, number, number];

/** The attitude in one event's data, normalized; null when the frame is not the contract's shape. */
export function parsePoseEvent(data: string): Quat | null {
  let parsed: unknown;
  try { parsed = JSON.parse(data); } catch { return null; }
  const q = (parsed as { q?: unknown } | null)?.q;
  if (!Array.isArray(q) || q.length !== 4 || !q.every(n => typeof n === 'number' && Number.isFinite(n))) return null;
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-6) return null;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

/** A vector turned by a unit quaternion (x, y, z, w). */
export function rotateByQuat(q: Quat, v: Vec3): Vec3 {
  const [qx, qy, qz, qw] = q;
  // t = 2 * cross(q.xyz, v); v' = v + w * t + cross(q.xyz, t)
  const tx = 2 * (qy * v.z - qz * v.y);
  const ty = 2 * (qz * v.x - qx * v.z);
  const tz = 2 * (qx * v.y - qy * v.x);
  return {
    x: v.x + qw * tx + (qy * tz - qz * ty),
    y: v.y + qw * ty + (qz * tx - qx * tz),
    z: v.z + qw * tz + (qx * ty - qy * tx),
  };
}

/** The eye for an attitude: on a sphere of the viewing distance around the display center, kept in front of the display. */
export function eyeFromPose(q: Quat, distance: number): Vec3 {
  const v = rotateByQuat(q, { x: 0, y: 0, z: distance });
  const lateral = Math.hypot(v.x, v.y);
  const off = Math.atan2(lateral, v.z);
  if (off <= POSE_MAX_OFF_AXIS_RAD) return v;
  // Keep the direction of the lean, and hold it at the limit.
  const k = (Math.sin(POSE_MAX_OFF_AXIS_RAD) * distance) / lateral;
  return { x: v.x * k, y: v.y * k, z: Math.cos(POSE_MAX_OFF_AXIS_RAD) * distance };
}

export interface PoseSample {
  q: Quat;
  /** Local time the frame arrived, ms. */
  at: number;
}

export interface EyeTarget {
  eye: Vec3;
  /** Smoothing time constant the renderer should ease with, ms. */
  smoothMs: number;
}

/**
 * The eye to aim for: the phone's while frames keep arriving, otherwise the saved point of view. A dropped
 * stream holds the last pose for the stale window, then the slow return starts.
 */
export function followTarget(last: PoseSample | null, now: number, saved: Vec3, distance: number): EyeTarget {
  if (last && now - last.at < POSE_STALE_MS) return { eye: eyeFromPose(last.q, distance), smoothMs: POSE_SMOOTH_MS };
  return { eye: saved, smoothMs: last ? POSE_RETURN_MS : 0 };
}
