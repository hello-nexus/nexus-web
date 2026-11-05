// Pure helpers for the AI assistant runtime/model progress display. Kept
// side-effect-free so they're covered directly by assistantProgress.test.ts
// instead of through component rendering.
import type { AiAssistantProgressFrame, AiAssistantStatus, AssistantPullProgress, AssistantRuntimeState } from '../../../api/aiIntegration';

/**
 * Whether the assistant is mid-operation: a runtime download/start in
 * progress, or a model pull that hasn't reached "success" yet. Drives when
 * the section refetches GET /ai/assistant/status after a live WS frame
 * settles, mirroring the "refetch the canonical resource once the push
 * signals terminal" idiom used for benchmark runs.
 */
export function isAssistantTransient(
  runtimeState: AssistantRuntimeState,
  pull: AssistantPullProgress | null,
): boolean {
  if (runtimeState === 'downloading' || runtimeState === 'starting') return true;
  if (pull && pull.status !== 'success') return true;
  return false;
}

/** Percent complete in [0, 100], rounded. Zero when total is unknown. */
export function progressPercent(received: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((received / total) * 100)));
}

export interface LocalSetupState {
  /** A runtime install, or a download of the selected model, is queued or running. Nothing else counts. */
  inFlight: boolean;
  /** The selected model is being loaded into GPU memory. */
  loading: boolean;
  /** The runtime is starting. */
  starting: boolean;
  runtimeError: boolean;
  /** The selected model is installed, whether or not the runtime is up. */
  hasModel: boolean;
  /** The runtime is up and the selected model is installed. */
  modelReady: boolean;
  /** Fraction in [0, 1] of the download in flight; null when none reports a size. */
  progress: number | null;
}

/**
 * Where the local assistant setup stands, from the service status plus the
 * latest live frame. A frame only wins while it reports something in flight,
 * the same rule the Wingman Local controls use for their rows. A removal or a
 * download of a model other than the selected one is not part of the setup.
 */
export function localSetupState(assistant: AiAssistantStatus, frame: AiAssistantProgressFrame | null): LocalSetupState {
  const frameTransient = frame !== null && isAssistantTransient(frame.runtimeState, frame.pull);
  const runtimeState = frameTransient && frame ? frame.runtimeState : assistant.runtimeState;
  const pull = (frameTransient && frame ? frame.pull : assistant.pull) ?? null;
  const runtimeUp = runtimeState === 'running' || runtimeState === 'installed';
  const active = assistant.activeModel;
  // Before a model is selected, the download in flight is the one being set up.
  const forSelected = (model: string | undefined) => active === '' || model === active;
  const pulling = (assistant.busy?.kind === 'pullingModel' && forSelected(assistant.busy.model))
    || (pull !== null && pull.status !== 'success' && forSelected(pull.model));
  const installing = runtimeState === 'downloading' || assistant.busy?.kind === 'installingRuntime';
  const selectedPull = pull !== null && forSelected(pull.model) && pull.total > 0 ? pull : null;
  const byteProgress = selectedPull
    ?? (frameTransient && frame?.downloadProgress && frame.downloadProgress.total > 0 ? frame.downloadProgress : null)
    ?? (assistant.downloadProgress && assistant.downloadProgress.total > 0 && runtimeState === 'downloading' ? assistant.downloadProgress : null);
  const hasModel = active !== '' && assistant.installedModels.some(m => m.id === active);
  return {
    progress: byteProgress ? Math.max(0, Math.min(1, byteProgress.received / byteProgress.total)) : null,
    inFlight: pulling || installing,
    loading: assistant.busy?.kind === 'loadingModel',
    starting: runtimeState === 'starting',
    runtimeError: runtimeState === 'error',
    hasModel,
    modelReady: runtimeUp && hasModel,
  };
}
