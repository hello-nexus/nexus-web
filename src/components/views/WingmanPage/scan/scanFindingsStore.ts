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

/**
 * Reads the findings again for everyone. A read that left before a later one must not overwrite the newer data, and a
 * failed read keeps the last good copy: the failure shows only while there is no data yet. Background callers share the
 * read already under way; pass `fresh` after a write, which must not be answered by a read that began before it.
 */
export function refreshScanFindings(fresh = false): Promise<void> {
  if (!fresh && inflight) return inflight;
  const mine = ++latest;
  const hidden = isHidden();
  const run = (async () => {
    const next = await fetchScanFindings();
    if (mine !== latest) return;
    if (next.kind === 'failed' && raw.kind === 'ok') return;
    raw = next;
    loadedHidden = hidden;
    if (next.kind === 'ok' && optimistic.size > 0) {
      const stillUnseen = new Set(next.data.items.filter(i => i.status === 'present' && i.unseen === true).map(i => i.key));
      const kept = [...optimistic].filter(k => stillUnseen.has(k));
      if (kept.length !== optimistic.size) optimistic = new Set(kept);
    }
    publish();
  })().finally(() => { if (inflight === tracked) inflight = null; });
  const tracked = run;
  inflight = tracked;
  return tracked;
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
  inflight = null;
  view = raw;
  listeners.forEach(l => l());
}
