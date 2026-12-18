// A WebGL buffer without preserveDrawingBuffer is readable only in the task that drew it,
// so renderers announce each finished draw and the co-browse sampler copies it right then.

type DrawnListener = (canvas: HTMLCanvasElement) => void;

let listener: DrawnListener | null = null;

/** Call right after a draw call on a WebGL canvas; a single null check when no session is watched. */
export function notifyCanvasDrawn(canvas: HTMLCanvasElement): void {
  if (listener) listener(canvas);
}

/** Installs the session's listener; returns the undo. */
export function setCanvasDrawnListener(next: DrawnListener): () => void {
  listener = next;
  return () => { if (listener === next) listener = null; };
}
