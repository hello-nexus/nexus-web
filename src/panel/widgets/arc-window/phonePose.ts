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
/** Time constant of the eye's ease back to the saved point of view once the stream drops, ms. */
export const POSE_RETURN_MS = 350;
/** Beyond this angle off the display's normal the eye is held, since the display cannot be seen from the side. */
export const POSE_MAX_OFF_AXIS_RAD = (62 * Math.PI) / 180;

const LATERAL_EPSILON = 1e-9;

export type Quat = readonly [number, number, number, number];

export interface PoseFrame {
  q: Quat;
  /** The sender's timestamp, ms; NaN when the frame carries none. */
  ts: number;
}

/** One event's data as an attitude (normalized) and its timestamp; null when the frame is not the contract's shape. */
export function parsePoseFrame(data: string): PoseFrame | null {
  let parsed: unknown;
  try { parsed = JSON.parse(data); } catch { return null; }
  const frame = parsed as { q?: unknown; ts?: unknown } | null;
  const q = frame?.q;
  if (!Array.isArray(q) || q.length !== 4 || !q.every(n => typeof n === 'number' && Number.isFinite(n))) return null;
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-6) return null;
  return { q: [q[0] / len, q[1] / len, q[2] / len, q[3] / len], ts: typeof frame?.ts === 'number' && Number.isFinite(frame.ts) ? frame.ts : NaN };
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
  // Pointed straight away from the display there is no lean to keep, so the eye goes back on the normal.
  if (lateral < LATERAL_EPSILON) return v.z >= 0 ? v : { x: 0, y: 0, z: distance };
  const off = Math.atan2(lateral, v.z);
  if (off <= POSE_MAX_OFF_AXIS_RAD) return v;
  // Keep the direction of the lean, and hold it at the limit.
  const k = (Math.sin(POSE_MAX_OFF_AXIS_RAD) * distance) / lateral;
  return { x: v.x * k, y: v.y * k, z: Math.cos(POSE_MAX_OFF_AXIS_RAD) * distance };
}

