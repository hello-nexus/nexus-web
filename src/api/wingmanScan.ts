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

export interface ScanMark { mark: ScanMarkKind; note?: string; markedUtcMs: number }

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
}

export type ScanChangeType = 'appeared' | 'gone' | 'startup-disabled' | 'startup-enabled' | 'uninstalled' | 'marked' | 'unmarked' | 'explained';

export interface ScanChange { tUtcMs: number; key: string; type: ScanChangeType; detail?: string }

export interface ScanFindings {
  lastScanUtcMs: number;
  supported: boolean;
  items: ScanItem[];
  changes: ScanChange[];
}

export interface ScanStatus {
  running: boolean;
  /** 0 to 1 while running, when the service can tell. */
  progress?: number;
}

/** A service that predates Scan answers 404, which the page reads as "hide the tab content". */
export type ScanFindingsResult =
  | { kind: 'ok'; data: ScanFindings }
  | { kind: 'unavailable' }
  | { kind: 'failed' };

async function getJson<T>(path: string): Promise<{ status: number; data: T | null }> {
  const { response, status } = await authFetchWithStatus(path, { cache: 'no-store' });
  if (!response || !response.ok) return { status, data: null };
  try {
    return { status, data: (await response.json()) as T };
  } catch {
    return { status, data: null };
  }
}

export async function fetchScanFindings(): Promise<ScanFindingsResult> {
  const { status, data } = await getJson<Partial<ScanFindings>>('/scan/findings');
  if (status === 404) return { kind: 'unavailable' };
  if (!data) return { kind: 'failed' };
  return {
    kind: 'ok',
    data: {
      lastScanUtcMs: Number.isFinite(data.lastScanUtcMs) ? data.lastScanUtcMs! : 0,
      supported: data.supported !== false,
      items: Array.isArray(data.items) ? data.items : [],
      changes: Array.isArray(data.changes) ? data.changes : [],
    },
  };
}

export async function fetchScanStatus(): Promise<ScanStatus | null> {
  const { data } = await getJson<Partial<ScanStatus>>('/scan/status');
  if (!data) return null;
  return { running: data.running === true, progress: typeof data.progress === 'number' ? data.progress : undefined };
}

interface Envelope { error?: boolean; msg?: string }

async function send(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<boolean> {
  const { response } = await authFetchWithStatus(path, { method, body });
  if (!response || !response.ok) return false;
  try {
    return (await response.json() as Envelope).error !== true;
  } catch {
    return true;
  }
}

const itemPath = (key: string) => encodeURIComponent(key);

/** Starts a scan; a scan already running counts as started, since the service keeps one at a time. */
export const runScan = () => send('/scan/run', 'POST');
export const putScanMark = (key: string, mark: ScanMarkKind, note?: string) =>
  send(`/scan/marks/${itemPath(key)}`, 'PUT', note ? { mark, note } : { mark });
export const deleteScanMark = (key: string) => send(`/scan/marks/${itemPath(key)}`, 'DELETE');
export const setScanStartup = (key: string, enabled: boolean) => send(`/scan/items/${itemPath(key)}/startup`, 'POST', { enabled });
export const uninstallScanItem = (key: string) => send(`/scan/items/${itemPath(key)}/uninstall`, 'POST');
