// Wingman Scan client: the service's /scan routes. The findings are one persistent
// record the service updates in place on each scan; the web only reads it and sends
// the user's choices, then reads it again.

import { authFetchWithStatus } from './service';

export type ScanCategory = 'essential' | 'driver-hardware' | 'game-launcher' | 'useful' | 'optional' | 'bloat' | 'suspicious' | 'unknown';
export type ScanGamingImpact = 'none' | 'low' | 'medium' | 'high';
export type ScanSafeToRemove = 'yes' | 'no' | 'maybe';
export type ScanMarkKind = 'known' | 'ignored';
export type ScanItemKind = 'app' | 'service' | 'task' | 'startup' | 'process' | 'store-app';

export interface ScanSource { kind: string; detail: string }

export interface ScanAi {
  what: string;
  category: ScanCategory;
  gamingImpact: ScanGamingImpact;
  safeToRemove: ScanSafeToRemove;
  note: string;
  explainedUtcMs: number;
}

export type CleanupAction = 'disable-startup' | 'stop' | 'uninstall' | 'remove-store-app';

/** What the service recommends for an item and why; `reasons` are codes the web turns into short lines. */
export interface ScanRecommendation { action: CleanupAction; reasons: string[] }

export interface ScanHardwareLink { vendor: string; present: boolean; lastSeenUtcMs?: number }

export interface ScanMark { mark: ScanMarkKind; note?: string; markedUtcMs: number }

export type ScanExplainState = 'explained' | 'pending' | 'local' | 'unavailable';

export interface ScanItem {
  key: string;
  name: string;
  publisher: string;
  kinds: ScanItemKind[];
  sources: ScanSource[];
  signer: string;
  signed: boolean;
  runsAsSystem: boolean;
  orphan: boolean;
  missingFile: boolean;
  parent?: string;
  memMb: number;
  cpuPct7d: number;
  inGameCpuPct?: number;
  inGameMemMb?: number;
  startupEnabled: boolean;
  firstSeenUtcMs: number;
  lastSeenUtcMs: number;
  status: 'present' | 'gone';
  localClass?: 'nexus' | 'yours';
  ai?: ScanAi;
  mark?: ScanMark;
  flagged: boolean;
  /** The service leaves null fields out, so the optional ones below are absent rather than null. */
  diskMb?: number;
  /** What the service will let the user do to it; false for system parts, drivers, Nexus, essentials and marked items. */
  canUninstall: boolean;
  canRemoveStoreApp: boolean;
  canDisableStartup: boolean;
  canStop: boolean;
  lastUsedUtcMs?: number;
  usedDays30: number;
  hardwareLink?: ScanHardwareLink;
  /** Nexus already controls this vendor's present hardware. */
  nexusReplaces: boolean;
  /** A game the user plays needs it: never offered for removal. */
  neededByGames: boolean;
  /** First seen after the baseline scan and within the service's new window; the service decides. */
  isNew: boolean;
  /** Present, flagged, not kept, new, and never marked seen by the user. Absent on a service that predates it: callers fall back to flagged and `isNew`. */
  unseen?: boolean;
  recommended?: ScanRecommendation;
  /** Absent on a service that predates it; only `pending` means a lookup is under way. */
  explainState?: ScanExplainState;
  explainReason?: string | null;
}

export type ScanChangeType = 'appeared' | 'gone' | 'startup-disabled' | 'startup-enabled' | 'uninstalled' | 'marked' | 'unmarked' | 'explained' | 'cleaned';

export interface ScanChange {
  tUtcMs: number;
  key: string;
  name: string;
  type: ScanChangeType;
  detail?: string;
  action?: CleanupAction;
  freedMemMb?: number;
  freedDiskMb?: number;
}

export interface ScanFindings {
  lastScanUtcMs: number;
  supported: boolean;
  items: ScanItem[];
  changes: ScanChange[];
  /** `completedUtcMs` is 0 until the automatic first scan finishes; `reviewed` goes true when the user has seen the report. */
  firstScan: { completedUtcMs: number; reviewed: boolean };
  /** Totals the service measured across every clean-up so far; all 0 before the first one. */
  reclaimed: { memMb: number; diskMb: number; startupItems: number; sinceUtcMs: number };
  /** The clean-up job still running, so a reopened tab can follow it. */
  activeCleanupJobId?: string;
}

export type CleanupStatus = 'queued' | 'running' | 'done' | 'failed' | 'needs-user';

export interface CleanupActionState {
  key: string;
  name?: string;
  action: CleanupAction;
  status: CleanupStatus;
  /** Machine-readable reason for a failed or waiting step; the web shows its own localized line for it, never `message`. */
  code?: string;
  message?: string;
  freedMemMb?: number;
  freedDiskMb?: number;
}

export interface CleanupJob {
  jobId?: string;
  /** running until every action is done or failed. */
  state?: 'running' | 'done';
  actions: CleanupActionState[];
  restorePoint?: { created: boolean; note?: string };
}

export interface ScanStatus {
  running: boolean;
  /** The service has no Scan routes (404) or Scan does not run on this system: nothing more to poll. */
  unavailable?: boolean;
  /** 0 to 1 while running, when the service can tell. */
  progress?: number;
}

/** A service that predates Scan answers 404, which the page reads as "hide the tab content". */
export type ScanFindingsResult =
  | { kind: 'ok'; data: ScanFindings }
  | { kind: 'unavailable' }
  | { kind: 'failed' };

async function getJson<T>(path: string, signal?: AbortSignal): Promise<{ status: number; data: T | null }> {
  const { response, status } = await authFetchWithStatus(path, { cache: 'no-store', signal });
  if (!response || !response.ok) return { status, data: null };
  try {
    return { status, data: (await response.json()) as T };
  } catch {
    return { status, data: null };
  }
}

/** `signal` ends a direct read; the tunnel takes none, so callers also stop waiting on their own. */
export async function fetchScanFindings(signal?: AbortSignal): Promise<ScanFindingsResult> {
  const { status, data } = await getJson<Partial<ScanFindings>>('/scan/findings', signal);
  if (status === 404) return { kind: 'unavailable' };
  if (!data) return { kind: 'failed' };
  return {
    kind: 'ok',
    data: {
      lastScanUtcMs: Number.isFinite(data.lastScanUtcMs) ? data.lastScanUtcMs! : 0,
      supported: data.supported !== false,
      items: Array.isArray(data.items) ? data.items : [],
      changes: Array.isArray(data.changes) ? data.changes : [],
      activeCleanupJobId: data.activeCleanupJobId,
      firstScan: data.firstScan ?? { completedUtcMs: 0, reviewed: false },
      reclaimed: data.reclaimed ?? { memMb: 0, diskMb: 0, startupItems: 0, sinceUtcMs: 0 },
    },
  };
}

export async function fetchScanStatus(): Promise<ScanStatus | null> {
  const { data, status } = await getJson<Partial<ScanStatus> & { supported?: boolean }>('/scan/status');
  if (status === 404) return { running: false, unavailable: true };
  if (!data) return null;
  if (data.supported === false) return { running: false, unavailable: true };
  return { running: data.running === true, progress: typeof data.progress === 'number' ? data.progress : undefined };
}

interface Envelope { error?: boolean; msg?: string; code?: string }

/** The outcome of one write, with the service's stable reason code on a refusal; its English text is never shown. */
export interface ScanActionResult { ok: boolean; code?: string }

async function send(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<boolean> {
  const { response } = await authFetchWithStatus(path, { method, body });
  if (!response || !response.ok) return false;
  try {
    return (await response.json() as Envelope).error !== true;
  } catch {
    return true;
  }
}

async function sendForResult(path: string, body?: unknown): Promise<ScanActionResult> {
  const { response } = await authFetchWithStatus(path, { method: 'POST', body });
  if (!response) return { ok: false };
  let envelope: Envelope = {};
  try { envelope = await response.json() as Envelope; } catch { /* a body-less answer carries no code */ }
  return response.ok && envelope.error !== true ? { ok: true } : { ok: false, code: envelope.code };
}

const itemPath = (key: string) => encodeURIComponent(key);

/** Starts a scan. A scan already running answers started=false with its id, which counts as started (the caller follows it); an empty id means none was started. */
export async function runScan(): Promise<boolean> {
  const { response } = await authFetchWithStatus('/scan/run', { method: 'POST' });
  if (!response || !response.ok) return false;
  try {
    const body = await response.json() as Envelope & { started?: boolean; scanId?: string };
    return body.error !== true && (body.started !== false || (typeof body.scanId === 'string' && body.scanId !== ''));
  } catch {
    return true;
  }
}
export const putScanMark = (key: string, mark: ScanMarkKind, note?: string) =>
  send(`/scan/marks/${itemPath(key)}`, 'PUT', note ? { mark, note } : { mark });
export const deleteScanMark = (key: string) => send(`/scan/marks/${itemPath(key)}`, 'DELETE');
export const setScanStartup = (key: string, enabled: boolean) => sendForResult(`/scan/items/${itemPath(key)}/startup`, { enabled });
export const uninstallScanItem = (key: string) => sendForResult(`/scan/items/${itemPath(key)}/uninstall`);

export const markFirstScanReviewed = () => send('/scan/first-review', 'POST');

export type ScanSeenResult = 'ok' | 'unsupported' | 'failed';

// A service that predates the route answers 404 once; the answer cannot change until it is updated, so it is never asked again.
let seenRouteMissing = false;
export const scanSeenSupported = (): boolean => !seenRouteMissing;
/** Test hook: forget a remembered 404. */
export const resetScanSeenSupport = (): void => { seenRouteMissing = false; };

/** The service takes at most this many keys per call. */
const SEEN_BATCH = 500;

/** The service refuses a whole call when any key is longer than this. */
export const SEEN_KEY_MAX = 512;

/** A key the service would accept; longer ones are never posted and simply stay unmarked. */
export const seenKeyPostable = (key: string): boolean => key.length > 0 && key.length <= SEEN_KEY_MAX;

export interface ScanSeenOutcome {
  result: ScanSeenResult;
  /** Keys that were not marked: the batch that failed and every batch after it. Earlier batches that succeeded are not here. */
  unmarked: string[];
}

/** Marks exactly these items as seen: the ones the page showed. A 404 latches, so an older service is never asked again. */
export async function markScanSeen(keys: readonly string[]): Promise<ScanSeenOutcome> {
  const postable = keys.filter(seenKeyPostable);
  if (seenRouteMissing) return { result: 'unsupported', unmarked: postable };
  for (let at = 0; at < postable.length; at += SEEN_BATCH) {
    const batch = postable.slice(at, at + SEEN_BATCH);
    const { response, status } = await authFetchWithStatus('/scan/seen', { method: 'POST', body: { keys: batch } });
    if (status === 404) { seenRouteMissing = true; return { result: 'unsupported', unmarked: postable.slice(at) }; }
    if (!response || !response.ok) return { result: 'failed', unmarked: postable.slice(at) };
    try {
      if ((await response.json() as Envelope).error === true) return { result: 'failed', unmarked: postable.slice(at) };
    } catch { /* a body-less answer is a success */ }
  }
  return { result: 'ok', unmarked: [] };
}

/** Starts one batch; the service runs it item by item and answers with a job to follow, or a refusal code. */
export async function startCleanup(actions: { key: string; action: CleanupAction }[], continueWithoutRestorePoint = false): Promise<{ jobId: string | null; code?: string }> {
  const { response } = await authFetchWithStatus('/scan/cleanup', { method: 'POST', body: continueWithoutRestorePoint ? { actions, continueWithoutRestorePoint } : { actions } });
  if (!response) return { jobId: null };
  try {
    const body = await response.json() as Envelope & { jobId?: string };
    return response.ok && body.error !== true && body.jobId ? { jobId: body.jobId } : { jobId: null, code: body.code };
  } catch {
    return { jobId: null };
  }
}

export async function fetchCleanupJob(jobId: string): Promise<CleanupJob | null> {
  const { data } = await getJson<Partial<CleanupJob>>(`/scan/cleanup/${encodeURIComponent(jobId)}`);
  return data && Array.isArray(data.actions) ? { jobId: data.jobId, state: data.state, actions: data.actions, restorePoint: data.restorePoint } : null;
}
