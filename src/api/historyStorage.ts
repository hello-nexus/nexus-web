import { classifyFetchOutcome, requestJson } from './fetchOutcome';

export interface HistoryStorageChoice {
  days: number;
  /** Estimated total disk use of all history at this retention. */
  estimatedBytes: number;
}

export interface HistoryStorageResponse {
  retentionDays: number;
  choices: HistoryStorageChoice[];
}

/** Ordered shortest-first, matching the service's accepted retention values. */
export const HISTORY_RETENTION_DAYS = [7, 30, 90, 182, 365];

export const DEFAULT_HISTORY_RETENTION_DAYS = 90;

export type HistoryStorageResult =
  | { kind: 'ok'; data: HistoryStorageResponse }
  | { kind: 'unsupported' }
  | { kind: 'error' };

/** `unsupported` when the service predates the route (404); `error` for any other failure or an unusable body. */
export async function fetchHistoryStorage(): Promise<HistoryStorageResult> {
  const { data, status } = await requestJson<HistoryStorageResponse>('/monitoring/history/storage');
  const outcome = classifyFetchOutcome(data, status, false);
  if (outcome === 'unsupported') return { kind: 'unsupported' };
  if (data && Array.isArray(data.choices)) return { kind: 'ok', data };
  return { kind: 'error' };
}
