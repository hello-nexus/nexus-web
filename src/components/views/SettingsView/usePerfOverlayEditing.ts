import { useEffect, useRef } from 'react';
import { setPerfOverlayEditing } from '../../../api/perfOverlay';

/** The service drops the lease after a longer silence than this. */
export const EDITING_HEARTBEAT_MS = 5000;

/**
 * Holds the editing lease while the customization modal is open, so the desktop overlay draws every item even
 * without a reading and the user can place things by looking at the real thing. The lease is sent on open, renewed
 * on a heartbeat, and released on close, on unmount and, best effort, when the page is hidden.
 * Opening also switches the overlay on if it was off, once per open, as an ordinary `enabled` write.
 */
export function usePerfOverlayEditing(
  open: boolean, serviceOnline: boolean, enabled: boolean | null, turnOn: () => void,
): void {
  const turnedOnRef = useRef(false);

  useEffect(() => {
    if (!open || !serviceOnline) return;
    void setPerfOverlayEditing(true);
    const beat = window.setInterval(() => { void setPerfOverlayEditing(true); }, EDITING_HEARTBEAT_MS);
    const onHide = () => { void setPerfOverlayEditing(false, true); };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.clearInterval(beat);
      window.removeEventListener('pagehide', onHide);
      void setPerfOverlayEditing(false);
    };
  }, [open, serviceOnline]);

  useEffect(() => {
    if (!open) { turnedOnRef.current = false; return; }
    if (!serviceOnline || enabled === null || turnedOnRef.current) return;
    turnedOnRef.current = true;
    if (!enabled) turnOn();
  }, [open, serviceOnline, enabled, turnOn]);
}
