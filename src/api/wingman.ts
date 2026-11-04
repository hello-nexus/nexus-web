// Wingman (the Nexus AI agent) client. One persistent stream of exchanges;
// routes exist only in DEV_TOOLS service builds.

import { authFetchWithStatus, fetchService, postService } from './service';

export type WingmanEffort = 'low' | 'medium' | 'high';

export interface WingmanModel {
  id: string;
  label: string;
}

export interface WingmanProvider {
  id: string;
  label: string;
  available: boolean;
  models: WingmanModel[];
}

export interface WingmanStatus {
  available: boolean;
  busy: boolean;
  provider: string;
  model: string;
  effort: WingmanEffort;
  providers: WingmanProvider[];
}

export interface WingmanConfigPatch {
  provider?: string;
  model?: string;
  effort?: WingmanEffort;
}

export interface WingmanAction {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
  ts: string;
}

export interface WingmanUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export interface WingmanExchange {
  id: string;
  ts: string;
  question: string;
  answer: string;
  provider: string;
  model: string;
  effort: WingmanEffort;
  actions: WingmanAction[];
  usage: WingmanUsage | null;
  error: string | null;
  durationMs: number;
}

export interface WingmanStreamPage {
  exchanges: WingmanExchange[];
  hasMore: boolean;
}

export type WingmanAskResult =
  | { kind: 'ok'; exchange: WingmanExchange }
  | { kind: 'busy' }
  | { kind: 'error' };

export const STREAM_PAGE_SIZE = 50;

export const fetchWingmanStatus = () =>
  fetchService<WingmanStatus>('/wingman/status');

export const postWingmanConfig = (patch: WingmanConfigPatch) =>
  postService<WingmanStatus>('/wingman/config', patch);

export const fetchWingmanStream = (before?: string, limit: number = STREAM_PAGE_SIZE) => {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set('before', before);
  return fetchService<WingmanStreamPage>(`/wingman/stream?${params.toString()}`);
};

/** Blocks until Wingman finishes (up to ~3 min); the service answers 409 while another ask runs. */
export async function askWingman(text: string, signal?: AbortSignal): Promise<WingmanAskResult> {
  const { response, status } = await authFetchWithStatus('/wingman/ask', { method: 'POST', body: { text }, signal });
  if (status === 409) return { kind: 'busy' };
  if (!response || !response.ok) return { kind: 'error' };
  try {
    const body = (await response.json()) as { exchange?: WingmanExchange };
    return body.exchange ? { kind: 'ok', exchange: body.exchange } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

export async function clearWingmanStream(): Promise<boolean> {
  const { response } = await authFetchWithStatus('/wingman/stream', { method: 'DELETE' });
  return !!response && response.ok;
}
