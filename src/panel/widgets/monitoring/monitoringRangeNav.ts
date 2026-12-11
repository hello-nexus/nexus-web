// Opens the Monitoring page framed on a past time span, for surfaces outside
// it (Frames). The dashboard navigates on the event and the page takes the
// span on mount, so a request never outlives the visit it was made for.
const NAV_EVENT = 'nexus-open-monitoring-range';

// A request the page never took (Monitoring turned off) expires instead of
// reframing a later visit.
const PENDING_MS = 10_000;
let pending: { from: number; to: number; at: number; overlay: boolean } | null = null;
let pendingApp: { name: string; at: number } | null = null;
const STAGED_EVENT = 'nexus-monitoring-staged';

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
  pending = { from, to, at: now, overlay: true };
  window.dispatchEvent(new Event(NAV_EVENT));
}

export function onOpenMonitoringRange(handler: () => void): () => void {
  const listener = () => handler();
  window.addEventListener(NAV_EVENT, listener);
  return () => window.removeEventListener(NAV_EVENT, listener);
}

/** `overlay` is true only for a span opened from a Frames session, which turns the FPS overlay on. */
export function takeMonitoringRange(now = Date.now()): { from: number; to: number; overlay: boolean } | null {
  const range = pending;
  pending = null;
  return range && now - range.at <= PENDING_MS ? { from: range.from, to: range.to, overlay: range.overlay } : null;
}

export interface MonitoringStage { from?: number; to?: number; app?: string }

/** Frames the page on a window and/or one app for a visit about to happen (or one already open). */
export function stageMonitoringView(req: MonitoringStage, now = Date.now()): void {
  if (typeof window === 'undefined') return;
  pending = req.from !== undefined && req.to !== undefined && req.from < req.to ? { from: req.from, to: req.to, at: now, overlay: false } : null;
  pendingApp = req.app ? { name: req.app, at: now } : null;
  window.dispatchEvent(new Event(STAGED_EVENT));
}

/** Fires when a view is staged, for a page that is already mounted. */
export function onMonitoringStaged(handler: () => void): () => void {
  const listener = () => handler();
  window.addEventListener(STAGED_EVENT, listener);
  return () => window.removeEventListener(STAGED_EVENT, listener);
}

export function takeMonitoringApp(now = Date.now()): string | null {
  const app = pendingApp;
  pendingApp = null;
  return app && now - app.at <= PENDING_MS ? app.name : null;
}
