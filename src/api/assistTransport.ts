// Runtime bridge between the separate assist-mode dashboard entry and the
// shared Nexus dashboard code (service.ts, useMultiplexSocket.ts).
//
// This module intentionally has ZERO imports from src/assist/ so the normal
// dashboard, phone panel, and service-embedded bundles never pull in any
// assist console or crypto code (enforced by securityIsolation.test.ts).
//
// Build-time guard (__ASSIST_DASHBOARD__):
// - True ONLY in vite.assistDashboard.config.ts (and Vitest).
// - False in vite.config.ts (normal web, phone panel, service-embedded) and
//   vite.reportViewer.config.ts.
// When false, installAssistTransport is a no-op, isAssistMode() is statically
// false, and Rollup dead-code-eliminates assist-only branches and AssistBanner
// from normal bundles.

/** Origin that resolveHttp() gives service URLs in assist mode; assistUrlBridge routes it through the session. */
export const ASSIST_URL_ORIGIN = 'https://assist.nexus.invalid';

export interface AssistStreamRequestLike {
  readonly method: string;
  readonly path: string;
  readonly headers?: Record<string, string>;
  readonly body?: string | Uint8Array | null;
  readonly signal?: AbortSignal;
}

/** Frames received from the customer's Nexus. */
export type AssistUiFrameLike =
  | { readonly t: 'ui_nav'; readonly route: string; readonly from: string; readonly seq: number }
  | {
      readonly t: 'ui_state';
      readonly key?: string;
      readonly value?: string | null;
      readonly snapshot?: Readonly<Record<string, string>>;
      readonly from: string;
      readonly seq: number;
    }
  | { readonly t: 'cb'; readonly d: string };

/** Frames the rep sends; the session stamps origin and sequence. */
export type AssistUiOutboundLike =
  | { readonly t: 'ui_nav'; readonly route: string }
  | { readonly t: 'ui_state'; readonly key: string; readonly value: string | null }
  | { readonly t: 'ping'; readonly target: string; readonly dx: number; readonly dy: number }
  | { readonly t: 'lighting'; readonly on: boolean }
  | { readonly t: 'cb_in'; readonly d: string };

export interface AssistTransportLike {
  readonly sessionId: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly webCommit: string;
  readonly bundleIntegrityDigest: string;
  /** Streams one HTTP request through the customer's service pipeline; the Response body is a credit-paced stream. */
  request(req: AssistStreamRequestLike): Promise<Response>;
  sendLiveFrame(plaintext: Uint8Array): Promise<void>;
  onLiveMessage(listener: (plaintext: Uint8Array<ArrayBuffer>) => void): () => void;
  sendUiFrame(frame: AssistUiOutboundLike): Promise<void>;
  onUiFrame(listener: (frame: AssistUiFrameLike) => void): () => void;
  endSession(reason?: 'rep_end' | 'console_error'): Promise<void>;
}

export interface AssistContextLike {
  readonly sessionId: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly reportedManufacturer: string;
  readonly reportedModel: string;
  readonly proofLevel: number;
  readonly webCommit: string;
  readonly serviceVersion: string;
  readonly onEndSession?: () => Promise<void> | void;
}

let activeTransport: AssistTransportLike | null = null;
let activeContext: AssistContextLike | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors during teardown/install.
    }
  }
}

/**
 * Installs the active assist-mode transport and session context.
 * Called exclusively by the separate assist-mode dashboard entry's mount().
 * Inert outside the assist-dashboard build (__ASSIST_DASHBOARD__ === false).
 * Returns a teardown function that clears the transport if it is still active.
 */
export function installAssistTransport(
  transport: AssistTransportLike,
  context: AssistContextLike,
): () => void {
  if (!__ASSIST_DASHBOARD__) {
    return () => {};
  }
  activeTransport = transport;
  activeContext = context;
  notify();
  return () => {
    if (activeTransport === transport) {
      activeTransport = null;
      activeContext = null;
      notify();
    }
  };
}

export function getAssistTransport(): AssistTransportLike | null {
  if (!__ASSIST_DASHBOARD__) return null;
  return activeTransport;
}

export function getAssistContext(): AssistContextLike | null {
  if (!__ASSIST_DASHBOARD__) return null;
  return activeContext;
}

export function isAssistMode(): boolean {
  return __ASSIST_DASHBOARD__ && activeTransport !== null;
}

export function subscribeAssistMode(listener: () => void): () => void {
  if (!__ASSIST_DASHBOARD__) return () => {};
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
