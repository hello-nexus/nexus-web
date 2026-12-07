// Opens the Monitoring page framed on a past time span, for surfaces outside
// it (Frames). The dashboard navigates on the event and the page takes the
// span on mount, so a request never outlives the visit it was made for.
const NAV_EVENT = 'nexus-open-monitoring-range';

/** Monitoring history keeps this many days; older spans have nothing to show. */
export const MONITORING_HISTORY_DAYS = 7;

let pending: { from: number; to: number } | null = null;

export function monitoringHistoryCovers(endUtcMs: number, now = Date.now()): boolean {
  return now - endUtcMs <= MONITORING_HISTORY_DAYS * 86_400_000;
}

/** Frames [startUtcMs, endUtcMs] with a little room either side. */
export function requestOpenMonitoringRange(startUtcMs: number, endUtcMs: number): void {
  if (typeof window === 'undefined') return;
  const pad = Math.max(30_000, (endUtcMs - startUtcMs) * 0.05);
  pending = { from: startUtcMs - pad, to: endUtcMs + pad };
  window.dispatchEvent(new Event(NAV_EVENT));
}

export function onOpenMonitoringRange(handler: () => void): () => void {
  const listener = () => handler();
  window.addEventListener(NAV_EVENT, listener);
  return () => window.removeEventListener(NAV_EVENT, listener);
}

export function takeMonitoringRange(): { from: number; to: number } | null {
  const range = pending;
  pending = null;
  return range;
}
