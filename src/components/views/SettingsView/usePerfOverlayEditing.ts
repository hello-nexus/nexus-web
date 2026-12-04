import { useEffect, useRef } from 'react';
import { setPerfOverlayEditing } from '../../../api/perfOverlay';

/** The service drops the lease after a longer silence than this. */
export const EDITING_HEARTBEAT_MS = 5000;

/** One id per modal open, naming the lease holder; a fallback covers a browser without `crypto.randomUUID`. */
export function newEditingClientId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Holds the editing lease while the customization modal is open and its page is visible, so the desktop overlay
 * draws every item even without a reading and the user can place things by looking at the real thing. The lease is
 * sent on open, renewed on a heartbeat, and released on close, on unmount and, best effort, when the page is
 * hidden or its tab is. A hidden page stops the heartbeat (a minimized dashboard must not keep placeholders on,
 * and a throttled timer would flap the lease); becoming visible again takes the lease back.
 * Opening also switches the overlay on if it was off, once per open, as an ordinary `enabled` write.
 */
export function usePerfOverlayEditing(
  open: boolean, serviceOnline: boolean, enabled: boolean | null, turnOn: () => void,
): void {
  const turnedOnRef = useRef(false);

  useEffect(() => {
    if (!open || !serviceOnline) return;
    const client = newEditingClientId();
    let beat: number | null = null;
    const stop = () => {
      if (beat !== null) { window.clearInterval(beat); beat = null; }
    };
    const start = () => {
      stop();
      void setPerfOverlayEditing(true, client);
      beat = window.setInterval(() => { void setPerfOverlayEditing(true, client); }, EDITING_HEARTBEAT_MS);
    };
    const release = (keepalive = false) => {
      void (keepalive ? setPerfOverlayEditing(false, client, true) : setPerfOverlayEditing(false, client));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { stop(); release(true); } else start();
    };
    const onHide = () => { stop(); release(true); };

    if (document.visibilityState !== 'hidden') start();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHide);
      release();
    };
  }, [open, serviceOnline]);

  useEffect(() => {
    if (!open) { turnedOnRef.current = false; return; }
    if (!serviceOnline || enabled === null || turnedOnRef.current) return;
    turnedOnRef.current = true;
    if (!enabled) turnOn();
  }, [open, serviceOnline, enabled, turnOn]);
}
