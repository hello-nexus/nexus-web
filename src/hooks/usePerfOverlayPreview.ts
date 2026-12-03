import { useEffect } from 'react';
import { setPerfOverlayPreview } from '../api/perfOverlay';

// Shorter than the service's lease, so a missed tick does not drop the preview.
export const PERF_OVERLAY_PREVIEW_RENEW_MS = 5000;

const send = (active: boolean) => { void setPerfOverlayPreview(active).catch(() => {}); };

/**
 * Keeps the service's live-preview lease alive while `active` and the page is visible, so the
 * overlay shows on screen while its settings are being edited. Releases it on disable, on
 * unmount, and while the page is hidden.
 */
export function usePerfOverlayPreview(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let timer: number | null = null;
    const start = () => {
      if (timer !== null) return;
      send(true);
      timer = window.setInterval(() => send(true), PERF_OVERLAY_PREVIEW_RENEW_MS);
    };
    const stop = () => {
      if (timer === null) return;
      window.clearInterval(timer);
      timer = null;
      send(false);
    };
    const onVisibility = () => { if (document.hidden) stop(); else start(); };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [active]);
}
