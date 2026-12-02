// Placement requests Wingman sent while no dashboard could take them. The
// app shell enqueues each one; the dashboard takes it when it is on screen.

export interface PlacementRequest {
  requestId: string;
  appId: string;
  size?: string;
  at: number;
}

const KEY = 'nexus.wingman.placeQueue';
const MAX_REQUESTS = 20;
export const PLACEMENT_TTL_MS = 10 * 60 * 1000;

let memory: PlacementRequest[] = [];
const listeners = new Set<() => void>();

function load(): PlacementRequest[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) memory = parsed.filter((r): r is PlacementRequest => !!r && typeof r.requestId === 'string' && typeof r.appId === 'string' && typeof r.at === 'number');
  } catch { /* storage unavailable: the in-memory copy stands */ }
  return memory;
}

function save(next: PlacementRequest[]): void {
  memory = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* in-memory only */ }
  listeners.forEach(fn => fn());
}

/** Requests still inside their lifetime, oldest first. */
export function pendingPlacements(now = Date.now()): PlacementRequest[] {
  return load().filter(r => now - r.at < PLACEMENT_TTL_MS);
}

/** Adds a request once per id. */
export function enqueuePlacement(request: Omit<PlacementRequest, 'at'>, now = Date.now()): void {
  const live = pendingPlacements(now);
  if (live.some(r => r.requestId === request.requestId)) return;
  save([...live, { ...request, at: now }].slice(-MAX_REQUESTS));
}

/** True for the caller that removed the request; false when it was already taken or expired. */
export function takePlacement(requestId: string, now = Date.now()): boolean {
  const live = pendingPlacements(now);
  if (!live.some(r => r.requestId === requestId)) return false;
  save(live.filter(r => r.requestId !== requestId));
  return true;
}

/** Runs `fn` when the queue changes in this window or, through shared storage, in another. */
export function subscribePlacements(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY || e.key === null) fn(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(fn); window.removeEventListener('storage', onStorage); };
}

export function resetPlacementQueueForTests(): void {
  memory = [];
  listeners.clear();
  try { window.localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
