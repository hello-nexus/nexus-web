// Opens the Monitoring page framed on a past time span, for surfaces outside
// it (Frames). The dashboard navigates on the event and the page takes the
// span on mount, so a request never outlives the visit it was made for.
const NAV_EVENT = 'nexus-open-monitoring-range';

// A request the page never took (Monitoring turned off) expires instead of
// reframing a later visit.
const PENDING_MS = 10_000;
let pending: { from: number; to: number; at: number } | null = null;

export function monitoringHistoryCovers(endUtcMs: number, retentionDays: number, now = Date.now()): boolean {
  return now - endUtcMs <= retentionDays * 86_400_000;
}

/** Frames [startUtcMs, endUtcMs] with a little room either side, clamped to
 *  the same retention the caller used to decide the button is shown. */
export function requestOpenMonitoringRange(startUtcMs: number, endUtcMs: number, retentionDays: number, now = Date.now()): void {
  if (typeof window === 'undefined') return;
  const pad = Math.max(30_000, (endUtcMs - startUtcMs) * 0.05);
  const oldest = now - retentionDays * 86_400_000;
  const from = Math.max(oldest, startUtcMs - pad);
  const to = endUtcMs + pad;
  if (from >= to) return;
  pending = { from, to, at: now };
  window.dispatchEvent(new Event(NAV_EVENT));
}

export function onOpenMonitoringRange(handler: () => void): () => void {
  const listener = () => handler();
  window.addEventListener(NAV_EVENT, listener);
  return () => window.removeEventListener(NAV_EVENT, listener);
}

export function takeMonitoringRange(now = Date.now()): { from: number; to: number } | null {
  const range = pending;
  pending = null;
  return range && now - range.at <= PENDING_MS ? { from: range.from, to: range.to } : null;
}
