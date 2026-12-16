// Wingman (the Nexus AI agent) client. One persistent stream of exchanges;
// routes exist only in dev-tools and internal-alpha service builds.

import { authFetchWithStatus, fetchService, postService } from './service';
import { postAiConfig } from './aiIntegration';

export type WingmanEffort = 'low' | 'medium' | 'high';

export interface WingmanModel {
  id: string;
  label: string;
}

export interface WingmanProvider {
  id: string;
  label: string;
  available: boolean;
  /** The provider can write widgets; absent on a service that predates it. */
  supportsAuthoring?: boolean;
  models: WingmanModel[];
  /** The provider's metered allowance as the service last saw it; absent for a provider without one or before the first read. */
  allowance?: WingmanAllowance | null;
}

/** Wingman Pro allowance: the share used this period, as nexus-api reports it. */
export interface WingmanAllowance {
  /** Integer in [0, 100]. */
  usedPercent: number;
  resetsAt?: string | null;
  exhausted: boolean;
}

export interface WingmanPending {
  /** The ask's id, which a cancel must name. Absent on a service that predates it. */
  id?: string;
  question: string;
  startedAt: string;
  /** The widget session the ask belongs to; null or absent for the main stream. */
  sessionId?: string | null;
}

/** Exactly one of prompt (sent as the next ask) or open (a destination id to navigate to) is set. */
export interface WingmanOption {
  label: string;
  prompt?: string;
  open?: string;
  /** Params for `open`, already whitelisted by the service. */
  with?: Record<string, string>;
}

export interface WingmanStatus {
  /** The Wingman master switch (AiIntegrationSettings.Enabled); available is false while it is off. */
  enabled?: boolean;
  available: boolean;
  busy: boolean;
  provider: string;
  model: string;
  effort: WingmanEffort;
  providers: WingmanProvider[];
  /** The ask the service is working on right now, set until it finishes. */
  pending?: WingmanPending | null;
  /** Why available is false (disabled, provider_unavailable, runtime_not_installed, runtime_installing, runtime_starting, runtime_error, model_downloading, no_model, or a Wingman Pro code: signed_out, not_entitled, allowance_exhausted, ai_disabled, offline); null when available. */
  reason?: string | null;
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
  /** The user cancelled the ask: no answer or error; actions that already ran stay listed. Absent on a service that predates it. */
  stopped?: boolean;
  /** Suggested follow-up asks, 0 to 4. Absent on a service that predates them. */
  options?: WingmanOption[];
  /** The model hit its output limit, so the answer ends early. Absent on a service that predates it. */
  truncated?: boolean;
}

export interface WingmanStreamPage {
  exchanges: WingmanExchange[];
  hasMore: boolean;
  /** For a widget session read: the key the session lives under now (a draft that created a widget answers with the widget's id). */
  sessionId?: string | null;
}

export type WingmanAskResult =
  /** sessionId is the session the exchange landed in: for a new-widget draft that created a widget, that widget's id. */
  | { kind: 'ok'; exchange: WingmanExchange; sessionId?: string | null }
  | { kind: 'busy' }
  /** The service refused because Wingman is not ready; reason is its machine-readable code. resetsAt comes with allowance_exhausted when the cloud named the reset time. */
  | { kind: 'unavailable'; reason: string; resetsAt?: string | null }
  /** The question exceeded the length limit; decided client side, never from a response. */
  | { kind: 'tooLong' }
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

/** One widget's own conversation, same page shape as the main stream. A key the service does not know is an empty page. */
export const fetchWingmanSession = (key: string, before?: string, limit: number = STREAM_PAGE_SIZE) => {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set('before', before);
  return fetchService<WingmanStreamPage>(`/wingman/sessions/${encodeURIComponent(key)}?${params.toString()}`);
};

/** Blocks until Wingman finishes (up to ~3 min); the service answers 409 while another ask runs. askId names this ask for cancelWingmanAsk. sessionId asks in a widget's own session (a widget id, or a `draft-` token for a widget not made yet); without it the ask goes to the main stream. */
export async function askWingman(text: string, askId?: string, signal?: AbortSignal, sessionId?: string): Promise<WingmanAskResult> {
  const { response, status } = await authFetchWithStatus('/wingman/ask', { method: 'POST', body: { text, askId, sessionId }, signal });
  if (status === 409) {
    // Busy carries no reason; a not-ready refusal does.
    const body = (await response?.json().catch(() => null)) as { reason?: string; resetsAt?: string | null } | null;
    return body?.reason ? { kind: 'unavailable', reason: body.reason, resetsAt: body.resetsAt ?? null } : { kind: 'busy' };
  }
  if (!response || !response.ok) return { kind: 'error' };
  try {
    const body = (await response.json()) as { exchange?: WingmanExchange; sessionId?: string | null };
    return body.exchange ? { kind: 'ok', exchange: body.exchange, sessionId: body.sessionId } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

/** Cancels one ask, from any surface: askId is the id the asking surface sent, or the pending ask's id from the status. The service answers 200 whether or not that ask still runs (a late cancel never stops a different ask); the ask itself returns the stopped exchange. */
export async function cancelWingmanAsk(askId: string): Promise<boolean> {
  const { response } = await authFetchWithStatus('/wingman/ask/cancel', { method: 'POST', body: { askId } });
  return !!response && response.ok;
}

/** One action Wingman wants to take, waiting for the user's yes or no. */
export interface WingmanConfirm {
  /** Names this prompt; an answer must carry it. */
  id: string;
  tool: string;
  /** What is being asked: `end-process`, `thermal-guard-off`, `thermal-guard-limit` or `wingman-action`. Absent from an older service, which only asks to end a process. */
  kind?: string;
  /** `wingman-action` only: a code from the closed set the window knows, e.g. `obs.streaming`. An unknown code is never shown. */
  action?: string;
  /** `wingman-action` only: sanitized display text from outside Nexus (an entity name, `start`, `stop`, a new value). Untrusted: plain text only. */
  target?: string;
  /** `thermal-guard-limit` only: the CPU limit now and the one that applies if approved, in Celsius. */
  fromC?: number;
  toC?: number;
  /** The process name; empty for a kind that is not about a process. */
  name: string;
  /** The app's own display name; the process name when none is known. */
  displayName: string;
  instances: number;
  memoryMb: number;
  cpuPercent: number;
}

export const WINGMAN_CONFIRM_TOPIC = 'wingman/confirm';

/** The open prompt, or null when none is open. Undefined when the read failed: that says nothing about the prompt. */
export async function fetchWingmanConfirm(): Promise<WingmanConfirm | null | undefined> {
  const { response } = await authFetchWithStatus('/wingman/confirm');
  if (!response || !response.ok) return undefined;
  try {
    const body = (await response.json()) as { confirm?: WingmanConfirm | null };
    return body.confirm ?? null;
  } catch {
    return undefined;
  }
}

/** False when the prompt was already closed (timed out or the ask was stopped). */
export async function answerWingmanConfirm(id: string, approve: boolean): Promise<boolean> {
  const { response } = await authFetchWithStatus('/wingman/confirm/answer', { method: 'POST', body: { id, approve } });
  return !!response && response.ok;
}

export type WingmanRunResult = { kind: 'ok' | 'failed'; summary: string } | { kind: 'notFound' | 'notAllowed' | 'disabled' | 'busy' } | { kind: 'error' };

/** Re-runs one recorded action. A tool error still answers 200 with ok false. */
export async function runWingmanAction(exchangeId: string, index: number): Promise<WingmanRunResult> {
  const { response, status } = await authFetchWithStatus('/wingman/actions/run', { method: 'POST', body: { exchangeId, index } });
  if (status === 404) return { kind: 'notFound' };
  if (status === 400) return { kind: 'notAllowed' };
  if (status === 409) {
    // Only the disabled refusal carries a reason; without one an ask or another run is in flight.
    const body = (await response?.json().catch(() => null)) as { reason?: string } | null;
    return { kind: body?.reason === 'disabled' ? 'disabled' : 'busy' };
  }
  if (!response || !response.ok) return { kind: 'error' };
  try {
    const body = (await response.json()) as { ok?: boolean; summary?: string };
    return { kind: body.ok ? 'ok' : 'failed', summary: body.summary ?? '' };
  } catch {
    return { kind: 'error' };
  }
}

export async function clearWingmanStream(): Promise<boolean> {
  const { response } = await authFetchWithStatus('/wingman/stream', { method: 'DELETE' });
  return !!response && response.ok;
}

/** Turns the Wingman master switch on and grants all six permissions, as onboarding does. */
export const enableWingmanWithAllPermissions = () =>
  postAiConfig({ enabled: true, capabilities: { telemetry: true, cooling: true, lighting: true, profiles: true, devices: true, history: true } });
