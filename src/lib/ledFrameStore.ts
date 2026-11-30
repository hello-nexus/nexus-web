import { createAdaptivePacer, pageFrameCap, panelDisplayHz } from './framePacer';

/**
 * Latest LED frame, shared outside React.
 *
 * The lighting output socket already delivers a full canvas ~30x a second, and
 * every device card wants to draw from it. Routing that through props would
 * re-render the whole device list at frame rate, so the frame lands here and
 * subscribers paint imperatively. One rAF drives every subscriber, and it only
 * fires them when the sequence actually moved.
 */
export interface LedFrame {
  pixels: Uint8Array | null;
  w: number;
  h: number;
  seq: number;
  /** Per-device LED bytes (RGB triples) keyed by the frame's device index.
   *  Views over the socket buffer, never copies. Absent for frames built
   *  outside the stream (idle placeholders). */
  devices?: ReadonlyMap<number, Uint8Array>;
  /** Per-device LED bytes before any brightness, keyed like `devices`. Empty when the service sent none. */
  plain?: ReadonlyMap<number, Uint8Array>;
}

const NO_DEVICES: ReadonlyMap<number, Uint8Array> = new Map();

let frame: LedFrame = { pixels: null, w: 0, h: 0, seq: 0, devices: NO_DEVICES };
const subscribers = new Set<(f: LedFrame) => void>();
let rafId: number | null = null;
let deliveredSeq = -1;
let shouldTick: ((ts: number) => boolean) | null = null;

export function publishLedFrame(
  pixels: Uint8Array | null,
  w: number,
  h: number,
  devices: ReadonlyMap<number, Uint8Array> = NO_DEVICES,
  plain: ReadonlyMap<number, Uint8Array> = NO_DEVICES,
): void {
  frame = { pixels, w, h, seq: frame.seq + 1, devices, plain };
}

/** Clears the frame so consumers fall back to their idle track (lighting off). */
export function clearLedFrame(): void {
  if (frame.pixels === null) return;
  frame = { pixels: null, w: 0, h: 0, seq: frame.seq + 1, devices: NO_DEVICES };
}

export function subscribeLedFrame(fn: (f: LedFrame) => void): () => void {
  subscribers.add(fn);
  // Paint once immediately so a card mounting between frames is never blank.
  fn(frame);
  if (rafId === null) {
    // The page's cap (the stream's rate or the record's frame cap, else the panel's refresh divider) bounds
    // the ticks; the rest only wake the loop.
    shouldTick = createAdaptivePacer(() => pageFrameCap(window.location.search), panelDisplayHz(window.location.search));
    loop();
  }
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0 && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };
}

function loop(ts: number = performance.now()): void {
  rafId = requestAnimationFrame(loop);
  if (shouldTick && !shouldTick(ts)) return;
  if (frame.seq === deliveredSeq) return;
  deliveredSeq = frame.seq;
  for (const fn of subscribers) fn(frame);
}
