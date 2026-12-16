import { fetchScanFindings, type ScanFindings, type ScanFindingsResult } from '../../../../api/wingmanScan';

export type ScanLoad = { kind: 'loading' } | ScanFindingsResult;

/**
 * The one copy of the findings every surface reads (sidebar badge, Home, Scan tab): a refresh by any of them updates all.
 * Keys the page has just shown are held as seen here at once, so the badge drops before the service answers; a fresh read
 * that confirms them (the item is no longer unseen, or gone) lets them go, and a failed call hands them back.
 */
let raw: ScanLoad = { kind: 'loading' };
let loadedHidden = false;
let optimistic: ReadonlySet<string> = new Set();
let view: ScanLoad = raw;
let latest = 0;
const listeners = new Set<() => void>();

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

function derive(): ScanLoad {
  if (raw.kind !== 'ok' || optimistic.size === 0) return raw;
  const data: ScanFindings = { ...raw.data, items: raw.data.items.map(i => (optimistic.has(i.key) && i.unseen === true ? { ...i, unseen: false } : i)) };
  return { kind: 'ok', data };
}

function publish(): void {
  view = derive();
  listeners.forEach(l => l());
}

export const getScanLoad = (): ScanLoad => view;
/** The current copy was read while the window was hidden, so what it says may be old. */
export const getScanLoadedHidden = (): boolean => loadedHidden;

export function subscribeScanFindings(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let inflight: Promise<void> | null = null;
let applied = 0;
const failureListeners = new Set<() => void>();

/** A read that has not answered by now is abandoned, so a hung request cannot hold the shared read open for good. */
export const READ_TIMEOUT_MS = 20_000;

/** Told when a read the user is waiting on (after a write) failed, while the last good copy stays on screen. */
export function subscribeReadFailure(listener: () => void): () => void {
  failureListeners.add(listener);
  return () => { failureListeners.delete(listener); };
}

async function readWithTimeout(): Promise<ScanFindingsResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ScanFindingsResult>(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve({ kind: 'failed' }); }, READ_TIMEOUT_MS);
  });
  try {
    return await Promise.race([fetchScanFindings(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * How a read relates to the one under way, and whether its failure is announced:
 * `shared` joins a read already in flight (background polls); `quiet` always starts a new one because the data just
 * changed (a scan ended, the window came back) but says nothing on failure; `write` starts a new one after a user write
 * and announces a failure through `subscribeReadFailure`.
 */
export type ReadMode = 'shared' | 'quiet' | 'write';

/**
 * Reads the findings again for everyone. A successful read is applied unless a newer successful one already was, so a
 * slow read is never lost to a newer one that failed. A failed read keeps the last good copy: the failure shows as the
 * error state only while there is no data yet.
 */
export function refreshScanFindings(mode: ReadMode = 'shared'): Promise<void> {
  if (mode === 'shared' && inflight) return inflight;
  const announce = mode === 'write';
  const mine = ++latest;
  const hidden = isHidden();
  const run: Promise<void> = (async () => {
    const next = await readWithTimeout();
    if (next.kind === 'failed') {
      if (raw.kind === 'ok') { if (announce) failureListeners.forEach(l => l()); return; }
      if (mine < latest) return;
    } else {
      if (mine < applied) return;
      applied = mine;
    }
    raw = next;
    loadedHidden = hidden;
    if (next.kind === 'ok' && optimistic.size > 0) {
      const stillUnseen = new Set(next.data.items.filter(i => i.status === 'present' && i.unseen === true).map(i => i.key));
      const kept = [...optimistic].filter(k => stillUnseen.has(k));
      if (kept.length !== optimistic.size) optimistic = new Set(kept);
    }
    publish();
  })().finally(() => { if (inflight === run) inflight = null; });
  inflight = run;
  return run;
}

export function addOptimisticSeen(keys: Iterable<string>): void {
  optimistic = new Set([...optimistic, ...keys]);
  publish();
}

export function removeOptimisticSeen(keys: Iterable<string>): void {
  const drop = new Set(keys);
  optimistic = new Set([...optimistic].filter(k => !drop.has(k)));
  publish();
}

/** Test hook. */
export function resetScanFindingsStore(): void {
  raw = { kind: 'loading' };
  loadedHidden = false;
  optimistic = new Set();
  latest += 1;
  applied = latest;
  inflight = null;
  view = raw;
  listeners.forEach(l => l());
}
