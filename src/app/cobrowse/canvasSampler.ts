// Canvas and WebGL boxes are not DOM, so the recorder cannot mirror them. Visible canvases
// are sampled here instead and sent as capped image frames, latest wins.
//
// A WebGL buffer without preserveDrawingBuffer is only readable in the task that drew it.
// Renderers announce each draw through drawn(), which copies that canvas on the spot; such a
// canvas is never sampled from the generic ticks, which run outside its draw and read black.
// Other canvases are sampled after every requestAnimationFrame callback. A read that comes
// back empty means the canvas has not drawn yet this frame; it is skipped and tried again.

import type { CbMessage } from '../../assist/shared/cobrowseCodec';

export const PRIMARY_FPS = 10;
export const OTHER_FPS = 2;
const PRIMARY_MAX_EDGE = 1280;
const OTHER_MAX_EDGE = 480;
const REFRESH_MS = 250;
const EMPTY_RETRY_MS = 50;
/** A canvas that stays empty this many reads in a row is sent anyway: it may just be sparse. */
const EMPTY_RETRIES = 4;
const PROBE_EDGE = 16;
const WEBP_QUALITY = 0.6;
const SECRET_SELECTOR = '[data-assist-mask]';

export interface GrabbedFrame {
  w: number;
  h: number;
  /** The copy shows nothing, which is what a WebGL buffer reads as before its draw this frame. */
  empty: boolean;
  encode(): Promise<Uint8Array | null>;
}

export interface CanvasSamplerDeps {
  now?: () => number;
  send: (msg: CbMessage) => void;
  /** False while the socket is backed up. */
  canSend: () => boolean;
  /** Mirror id of the canvas, or a negative number when the recorder has not seen it. */
  nodeIdOf: (canvas: HTMLCanvasElement) => number;
  /** Copies the canvas synchronously, scaled to at most maxEdge. */
  grab: (canvas: HTMLCanvasElement, maxEdge: number) => GrabbedFrame | null;
  /** Where the rep's pointer is, in viewport coordinates. */
  pointer: () => { x: number; y: number } | null;
  list?: () => HTMLCanvasElement[];
}

export interface CanvasSampler {
  /** Call right after a frame's drawing ran, and on a timer for canvases that draw outside frames. */
  tick(): void;
  /** A renderer finished drawing this canvas just now. */
  drawn(canvas: HTMLCanvasElement): void;
  destroy(): void;
}

function isShown(canvas: HTMLCanvasElement): boolean {
  if (!canvas.isConnected || canvas.closest(SECRET_SELECTOR)) return false;
  const r = canvas.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  return r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
}

function areaOf(canvas: HTMLCanvasElement): number {
  const r = canvas.getBoundingClientRect();
  return r.width * r.height;
}

export function createCanvasSampler(deps: CanvasSamplerDeps): CanvasSampler {
  const now = deps.now ?? (() => performance.now());
  const list = deps.list ?? (() => Array.from(document.querySelectorAll('canvas')));
  const lastSent = new WeakMap<HTMLCanvasElement, number>();
  const retryAt = new WeakMap<HTMLCanvasElement, number>();
  const emptyStreak = new WeakMap<HTMLCanvasElement, number>();
  const inFlight = new WeakSet<HTMLCanvasElement>();
  const announced = new WeakSet<HTMLCanvasElement>();
  let shown: HTMLCanvasElement[] = [];
  let primary: HTMLCanvasElement | null = null;
  let refreshedAt = Number.NEGATIVE_INFINITY;
  let seq = 0;
  let destroyed = false;

  const refresh = (t: number) => {
    refreshedAt = t;
    shown = list().filter(isShown);
    const at = deps.pointer();
    const under = at ? document.elementFromPoint(at.x, at.y)?.closest('canvas') ?? null : null;
    const focused = document.activeElement?.closest?.('canvas') ?? null;
    primary = (under && shown.includes(under) ? under : null)
      ?? (focused && shown.includes(focused) ? focused : null)
      ?? shown.reduce<HTMLCanvasElement | null>((best, c) => (!best || areaOf(c) > areaOf(best) ? c : best), null);
  };

  const sample = (canvas: HTMLCanvasElement, t: number) => {
    const isPrimary = canvas === primary;
    const interval = 1000 / (isPrimary ? PRIMARY_FPS : OTHER_FPS);
    if (inFlight.has(canvas)) return;
    if (t - (lastSent.get(canvas) ?? Number.NEGATIVE_INFINITY) < interval) return;
    if (t < (retryAt.get(canvas) ?? Number.NEGATIVE_INFINITY)) return;
    const nodeId = deps.nodeIdOf(canvas);
    if (nodeId < 0) return;
    const frame = deps.grab(canvas, isPrimary ? PRIMARY_MAX_EDGE : OTHER_MAX_EDGE);
    if (!frame) { retryAt.set(canvas, t + EMPTY_RETRY_MS); return; }
    const streak = frame.empty ? (emptyStreak.get(canvas) ?? 0) + 1 : 0;
    emptyStreak.set(canvas, streak % EMPTY_RETRIES);
    if (frame.empty && streak < EMPTY_RETRIES) { retryAt.set(canvas, t + EMPTY_RETRY_MS); return; }
    lastSent.set(canvas, t);
    inFlight.add(canvas);
    void frame.encode().then((bytes) => {
      inFlight.delete(canvas);
      if (destroyed || !bytes) return;
      deps.send({ type: 'canvas', nodeId, w: frame.w, h: frame.h, seq: seq++, bytes });
    }, () => { inFlight.delete(canvas); });
  };

  return {
    tick() {
      if (destroyed || document.hidden || !deps.canSend()) return;
      const t = now();
      if (t - refreshedAt >= REFRESH_MS) refresh(t);
      for (const canvas of shown) if (!announced.has(canvas)) sample(canvas, t);
    },
    drawn(canvas) {
      if (destroyed || document.hidden || !deps.canSend()) return;
      announced.add(canvas);
      const t = now();
      if (t - refreshedAt >= REFRESH_MS) refresh(t);
      if (shown.includes(canvas)) sample(canvas, t);
    },
    destroy() {
      destroyed = true;
      shown = [];
      primary = null;
    },
  };
}

/** Browser implementation of the sampler's copy step: draw into a small staging canvas right now, encode later. */
export function grabCanvas(canvas: HTMLCanvasElement, maxEdge: number): GrabbedFrame | null {
  const sw = canvas.width;
  const sh = canvas.height;
  if (sw === 0 || sh === 0) return null;
  const rect = canvas.getBoundingClientRect();
  const shownEdge = Math.max(rect.width, rect.height);
  const edge = Math.min(maxEdge, shownEdge > 0 ? Math.ceil(shownEdge) : maxEdge, Math.max(sw, sh));
  const scale = edge / Math.max(sw, sh);
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const staging = document.createElement('canvas');
  staging.width = w;
  staging.height = h;
  const ctx = staging.getContext('2d');
  const probe = document.createElement('canvas');
  probe.width = PROBE_EDGE;
  probe.height = PROBE_EDGE;
  const probeCtx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx || !probeCtx) return null;
  let empty = true;
  try {
    ctx.drawImage(canvas, 0, 0, w, h);
    probeCtx.drawImage(canvas, 0, 0, PROBE_EDGE, PROBE_EDGE);
    const pixels = probeCtx.getImageData(0, 0, PROBE_EDGE, PROBE_EDGE).data;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] !== 0) { empty = false; break; }
    }
  } catch {
    return null;
  }
  return {
    w,
    h,
    empty,
    encode: () => new Promise<Uint8Array | null>((resolve) => {
      staging.toBlob((blob) => {
        if (!blob) { resolve(null); return; }
        void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), () => resolve(null));
      }, 'image/webp', WEBP_QUALITY);
    }),
  };
}

/** Runs onFrame right after each requestAnimationFrame callback while installed. */
export function hookAnimationFrames(onFrame: () => void): () => void {
  const original = window.requestAnimationFrame;
  window.requestAnimationFrame = function patched(this: Window, callback: FrameRequestCallback) {
    return original.call(this, (time) => {
      try {
        callback(time);
      } finally {
        onFrame();
      }
    });
  };
  return () => { window.requestAnimationFrame = original; };
}
