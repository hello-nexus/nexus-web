// Placement requests Wingman sent while no dashboard could take them. The
// app shell enqueues each one; the dashboard takes it when it is on screen.

export interface PlacementRequest {
  requestId: string;
  appId: string;
  size?: string;
  at: number;
}

const KEY = 'nexus.wingman.placeQueue';
const TAKEN_KEY = 'nexus.wingman.placeTaken';
const MAX_REQUESTS = 20;
export const PLACEMENT_TTL_MS = 10 * 60 * 1000;

let memory: PlacementRequest[] = [];
let memoryTaken: { requestId: string; at: number }[] = [];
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

function loadTaken(now: number): { requestId: string; at: number }[] {
  try {
    const raw = window.localStorage.getItem(TAKEN_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) memoryTaken = parsed.filter((r): r is { requestId: string; at: number } => !!r && typeof r.requestId === 'string' && typeof r.at === 'number');
  } catch { /* storage unavailable: the in-memory copy stands */ }
  return memoryTaken.filter(r => now - r.at < PLACEMENT_TTL_MS);
}

function saveTaken(next: { requestId: string; at: number }[]): void {
  memoryTaken = next;
  try { window.localStorage.setItem(TAKEN_KEY, JSON.stringify(next)); } catch { /* in-memory only */ }
}

/** Requests still inside their lifetime, oldest first. */
export function pendingPlacements(now = Date.now()): PlacementRequest[] {
  return load().filter(r => now - r.at < PLACEMENT_TTL_MS);
}

/** Adds a request once per id. */
export function enqueuePlacement(request: Omit<PlacementRequest, 'at'>, now = Date.now()): void {
  const all = load();
  if (all.some(r => r.requestId === request.requestId)) return;
  // A window that was slower than the one that took the request must not queue it again.
  if (loadTaken(now).some(r => r.requestId === request.requestId)) return;
  // Expired entries stay until takeExpiredPlacements reports them.
  save([...all, { ...request, at: now }].slice(-MAX_REQUESTS));
}

/** True for the caller that removed the request; false when it was already taken or expired. */
export function takePlacement(requestId: string, now = Date.now()): boolean {
  const live = pendingPlacements(now);
  if (!live.some(r => r.requestId === requestId)) return false;
  saveTaken([...loadTaken(now), { requestId, at: now }].slice(-MAX_REQUESTS));
  save(load().filter(r => r.requestId !== requestId));
  return true;
}

/** Removes the requests that outlived their lifetime and returns them, so the user can be told they were not placed. */
export function takeExpiredPlacements(now = Date.now()): PlacementRequest[] {
  const all = load();
  const expired = all.filter(r => now - r.at >= PLACEMENT_TTL_MS);
  if (expired.length > 0) save(all.filter(r => now - r.at < PLACEMENT_TTL_MS));
  return expired;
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
  memoryTaken = [];
  listeners.clear();
  try { window.localStorage.removeItem(KEY); window.localStorage.removeItem(TAKEN_KEY); } catch { /* storage unavailable */ }
}
