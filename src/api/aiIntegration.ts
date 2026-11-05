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
  history: boolean;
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

/** 409 while another assistant operation runs, 400 for an unknown or not installed model; null on any failure. */
export const loadModel = (model: string) =>
  postService<AiAssistantStatus>('/ai/assistant/model/load', { model });

export const unloadModel = () =>
  postService<AiAssistantStatus>('/ai/assistant/model/unload', {});

export const selectModel = (model: string) =>
  postService<AiAssistantStatus>('/ai/assistant/model/select', { model });
