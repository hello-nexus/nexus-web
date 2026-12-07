import { requestJson } from './fetchOutcome';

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

/** Null when the route is absent or the request fails; the picker then shows no sizes. */
export async function fetchHistoryStorage(): Promise<HistoryStorageResponse | null> {
  const { data } = await requestJson<HistoryStorageResponse>('/monitoring/history/storage');
  return data && Array.isArray(data.choices) ? data : null;
}
