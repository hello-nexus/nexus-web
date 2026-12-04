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

/** Holds the editing lease while the modal is open and visible (renewed on a heartbeat, released on hide, close and unmount), and switches the overlay on once per open. */
export function usePerfOverlayEditing(
  open: boolean, serviceOnline: boolean, enabled: boolean | null, turnOn: () => void,
): void {
  const turnedOnRef = useRef(false);

  useEffect(() => {
    if (!open || !serviceOnline) return;
    let client = newEditingClientId();
    // After a release the service ignores a late heartbeat from the same holder for a moment, so a return takes a new id.
    let released = false;
    let beat: number | null = null;
    const stop = () => {
      if (beat !== null) { window.clearInterval(beat); beat = null; }
    };
    const start = () => {
      stop();
      if (released) { client = newEditingClientId(); released = false; }
      void setPerfOverlayEditing(true, client);
      beat = window.setInterval(() => { void setPerfOverlayEditing(true, client); }, EDITING_HEARTBEAT_MS);
    };
    const release = (keepalive = false) => {
      released = true;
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
