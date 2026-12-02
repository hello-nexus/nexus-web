// AI Integration (MCP) settings API client. The local service hosts a
// separate MCP endpoint that AI agents connect to (loopback by default, all
// interfaces while allowRemote is on); this module is the dashboard's
// control surface for it (GET /ai/status, POST /ai/config, POST
// /ai/token/rotate). All three endpoints return the same AiStatusResponse
// envelope so a caller can always apply the response straight back onto
// local state without a follow-up GET.
//
// It also carries the local AI assistant client surface: a managed Ollama
// runtime + model catalog the service downloads and runs in-process, driven
// through /ai/assistant/* (GET status, POST runtime/model mutations) plus
// the `aiAssistant` multiplex WS topic for live download/pull progress.

import { authFetchWithStatus, fetchService, postService } from './service';

export interface AiCapabilities {
  telemetry: boolean;
  cooling: boolean;
  lighting: boolean;
  profiles: boolean;
  devices: boolean;
  history: boolean;
  widgets: boolean;
}

export interface AiStatusResponse {
  enabled: boolean;
  running: boolean;
  port: number;
  endpoint: string;
  /** Empty until a token has been minted (first enable). */
  token: string;
  lastError: string | null;
  capabilities: AiCapabilities;
  allowRemote: boolean;
}

export interface AiConfigPatch {
  enabled?: boolean;
  capabilities?: Partial<AiCapabilities>;
  allowRemote?: boolean;
}

export const fetchAiStatus = () =>
  fetchService<AiStatusResponse>('/ai/status');

export const postAiConfig = (patch: AiConfigPatch) =>
  postService<AiStatusResponse>('/ai/config', patch);

export const rotateAiToken = () =>
  postService<AiStatusResponse>('/ai/token/rotate', {});

// ── Local AI assistant ──────────────────────────────────────────────────────

export type AssistantRuntimeState =
  | 'notInstalled' | 'downloading' | 'installed' | 'starting' | 'running' | 'error';

export interface AssistantDownloadProgress {
  received: number;
  total: number;
}

export interface AssistantPullProgress {
  model: string;
  /** Raw status phrase from Ollama's pull stream (e.g. "pulling manifest"), not localized. */
  status: string;
  received: number;
  total: number;
}

export interface AssistantInstalledModel {
  id: string;
  sizeBytes: number;
}

export interface AssistantCatalogModel {
  id: string;
  label: string;
  downloadBytes: number;
  /** Free-form RAM guidance string from the service, rendered as-is. */
  ramHint: string;
  recommended: boolean;
  /** GPU memory this model needs, in GB. */
  requiredGpuMemoryGb: number;
  /** Whether the detected GPU memory fits the model; null when it is unknown. */
  fitsGpu: boolean | null;
}

export type AssistantBusyKind = 'installingRuntime' | 'removingRuntime' | 'pullingModel' | 'removingModel' | 'loadingModel';

export interface AssistantBusy {
  kind: AssistantBusyKind;
  model?: string;
}

export interface AiAssistantStatus {
  runtimeState: AssistantRuntimeState;
  /** The model download in flight, with its percent source. */
  pull?: AssistantPullProgress | null;
  /** Why the last model download failed; cleared when the next pull starts. */
  pullError?: string | null;
  /** Why the runtime install or start failed. */
  lastError?: string | null;
  downloadProgress: AssistantDownloadProgress | null;
  installedModels: AssistantInstalledModel[];
  activeModel: string;
  catalog: AssistantCatalogModel[];
  /** Detected GPU memory in GB; null when unknown. */
  gpuMemoryGb: number | null;
  busy: AssistantBusy | null;
  /** GPU memory in use across all processes, in GB; null when unknown. */
  gpuMemoryUsedGb?: number | null;
  /** The model currently resident in GPU memory; null when none is loaded. */
  loadedModel?: AssistantLoadedModel | null;
}

export interface AssistantLoadedModel {
  id: string;
  /** GPU memory the loaded model holds, in GB. */
  vramGb: number;
  sizeGb: number;
}

/** Live progress frame broadcast on the `aiAssistant` multiplex WS topic. */
export interface AiAssistantProgressFrame {
  runtimeState: AssistantRuntimeState;
  downloadProgress: AssistantDownloadProgress | null;
  pull: AssistantPullProgress | null;
}

export const fetchAssistantStatus = () =>
  fetchService<AiAssistantStatus>('/ai/assistant/status');

export const installRuntime = () =>
  postService<AiAssistantStatus>('/ai/assistant/runtime/install', {});

export const removeRuntime = () =>
  postService<AiAssistantStatus>('/ai/assistant/runtime/remove', {});

async function readJson(response: Response | null): Promise<unknown> {
  if (!response) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export const NEEDS_MORE_GPU_MEMORY = 'needs_more_gpu_memory';

/**
 * Resolves to NEEDS_MORE_GPU_MEMORY only for the service's machine-readable
 * GPU refusal. Any other failure (including a 409 for a busy or blocked
 * runtime) resolves to null.
 */
export async function pullModel(model: string): Promise<AiAssistantStatus | typeof NEEDS_MORE_GPU_MEMORY | null> {
  const { response, status } = await authFetchWithStatus('/ai/assistant/model/pull', { method: 'POST', body: { model } });
  if (status === 409) {
    const body = await readJson(response);
    const refusal = body && typeof body === 'object' ? (body as { error?: unknown }).error : null;
    return refusal === NEEDS_MORE_GPU_MEMORY ? NEEDS_MORE_GPU_MEMORY : null;
  }
  if (!response || !response.ok) return null;
  return (await readJson(response)) as AiAssistantStatus | null;
}

export const removeModel = (model: string) =>
  postService<AiAssistantStatus>('/ai/assistant/model/remove', { model });

export type ModelActionResult =
  | { kind: 'ok'; status: AiAssistantStatus }
  /** 409: an ask, an action re-run or another load holds the lock. */
  | { kind: 'busy' }
  /** 503: the runtime is running but not answering. */
  | { kind: 'unreachable' }
  | { kind: 'error' };

async function modelAction(path: string, body: Record<string, unknown>): Promise<ModelActionResult> {
  const { response, status } = await authFetchWithStatus(path, { method: 'POST', body });
  if (status === 409) return { kind: 'busy' };
  if (status === 503) return { kind: 'unreachable' };
  if (!response || !response.ok) return { kind: 'error' };
  try {
    return { kind: 'ok', status: (await response.json()) as AiAssistantStatus };
  } catch {
    return { kind: 'error' };
  }
}

/** Loads the model into GPU memory and makes it the active one. 400 for an unknown or not installed model. */
export const loadModel = (model: string) => modelAction('/ai/assistant/model/load', { model });

/** Frees GPU memory. Never refused; does nothing when nothing is loaded. */
export const unloadModel = () => modelAction('/ai/assistant/model/unload', {});

/** Selects the active model without loading it; the service unloads a different loaded one. */
export const selectActiveModel = (model: string) => modelAction('/ai/assistant/model/select', { model });

export const selectModel = (model: string) =>
  postService<AiAssistantStatus>('/ai/assistant/model/select', { model });
