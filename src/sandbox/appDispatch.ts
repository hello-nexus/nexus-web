import { postService } from '../api/service';
import { downloadSupportBundle } from '../api/diagnostics';
import { getRenderCapture } from './renderCapture';
import { beginSwitchDispatch, PROFILE_SWITCH_ACTION } from './appDispatchIdle';
import { askUser, needsConfirmation, type ConfirmOutcome } from './appConfirm';

/** Host actions the web host performs itself because the result is a browser download. */
export const SUPPORT_BUNDLE_ACTION = 'diagnostics.supportBundle';

interface AppDispatchOptions {
  appId: string;
  /** The name the user knows the app by, shown in the confirmation dialog. */
  appName?: string;
  /** The manifest's capabilities.dispatch allowlist; a host-handled action runs only when listed. */
  allowed: readonly string[];
  /** Called when the support bundle download fails. */
  onSupportBundleFailed?: () => void;
}

// The service rate-limits a bundle per app; the web host runs it itself, so it gates the same way.
const BUNDLE_COOLDOWN_MS = 30_000;
// A failed download cools down briefly, so a failing app cannot loop the route.
const BUNDLE_RETRY_MS = 5_000;
interface BundleGate { inflight: Promise<unknown> | null; until: number }
const bundleGates = new Map<string, BundleGate>();

interface ConfirmMint { ok?: boolean; token?: string }

const NOT_CONFIRMED: Record<Exclude<ConfirmOutcome, 'yes'>, string> = {
  no: 'declined by the user',
  busy: 'a confirmation for this app is already open',
  cooling: 'the user declined a moment ago',
  noHost: 'there is no Nexus window to confirm in',
};

/** Test seam: forget every app's in-flight bundle and cooldown. */
export function _resetSupportBundleGatesForTests(): void {
  bundleGates.clear();
}

/**
 * Builds the host dispatch for one app. diagnostics.supportBundle is handled
 * here (same download as the Diagnostics page button); every other action goes
 * to the service. Both resolve the { ok, result } envelope.
 */
export function createAppDispatch({ appId, appName, allowed, onSupportBundleFailed }: AppDispatchOptions) {
  return async (action: string, args?: Record<string, unknown>): Promise<unknown> => {
    if (action === SUPPORT_BUNDLE_ACTION) {
      if (!allowed.includes(action)) return { ok: false, error: `action '${action}' not in manifest allowlist` };
      const gate = bundleGates.get(appId) ?? { inflight: null, until: 0 };
      bundleGates.set(appId, gate);
      // A call while one runs shares its result; after a download, saved or failed, a cooldown refuses quietly.
      if (gate.inflight) return gate.inflight;
      if (Date.now() < gate.until) return { ok: false, error: 'cooldown' };
      gate.inflight = (async () => {
        const saved = await downloadSupportBundle();
        if (!saved) {
          onSupportBundleFailed?.();
          gate.until = Date.now() + BUNDLE_RETRY_MS;
          return { ok: false, error: 'support bundle download failed' };
        }
        gate.until = Date.now() + BUNDLE_COOLDOWN_MS;
        return { ok: true, result: { saved: true } };
      })().finally(() => { gate.inflight = null; });
      return gate.inflight;
    }
    const renderCapture = getRenderCapture();
    // An action that acts on the user's machine needs the user's yes to this exact call. A render capture never asks:
    // the service answers it with a preview, so nothing is shown and nothing runs.
    let confirmToken: string | undefined;
    if (needsConfirmation(action) && !renderCapture) {
      if (!allowed.includes(action)) return { ok: false, error: `action '${action}' not in manifest allowlist` };
      const callArgs = args ?? {};
      const outcome = await askUser({ appId, appName: appName || appId, action, args: callArgs });
      if (outcome !== 'yes') return { ok: false, error: NOT_CONFIRMED[outcome] };
      const minted = await postService<ConfirmMint>('/apps-api/confirm', { appId, action, args: callArgs });
      // A refusal answers null, like any refused dispatch.
      if (!minted?.ok || !minted.token) return null;
      confirmToken = minted.token;
    }
    // Only a profile switch ends in an app-data reset, so only it holds one back.
    const done = action === PROFILE_SWITCH_ACTION ? beginSwitchDispatch() : () => {};
    try {
      return await postService<unknown>('/apps-api/dispatch', { appId, action, args: args ?? {}, ...(renderCapture ? { renderCapture } : {}), ...(confirmToken ? { confirmToken } : {}) });
    } finally {
      done();
    }
  };
}
