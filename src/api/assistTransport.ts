// Runtime bridge between the separate assist-mode dashboard entry and the
// shared Nexus dashboard code (service.ts, useMultiplexSocket.ts, view-only
// UI gates).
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
// false, and Rollup dead-code-eliminates assist-only branches, AssistBanner,
// and supportCapabilities.json from normal bundles.

import {
  isAssistRequestAllowedByCapabilities,
  isAssistTopicAllowedByCapabilities,
  matchAssistRouteCapability,
  type AssistRouteClass,
} from './assistCapabilities';

export type { AssistRouteClass };

export type AssistExportKindLike = 'support_bundle' | 'diagnostics_report';

export interface AssistRestRequestLike {
  readonly method: string;
  readonly path: string;
  readonly body?: string;
  readonly contentType?: string;
}

export interface AssistRestResponseLike {
  readonly id: number;
  readonly status: number;
  readonly body: string;
  readonly contentType?: string;
  readonly base64?: boolean;
}

export interface AssistGrantStateLike {
  readonly granted: boolean;
  readonly grantEpoch: number;
  readonly changeChallengeId: string | null;
  readonly lastChangeSeq: number;
  readonly cooldownRetryAfterSec: number | null;
}

export interface AssistExportResultLike {
  readonly exportId: string;
  readonly kind: AssistExportKindLike;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly sha256Digest: string;
}

export interface AssistTransportLike {
  readonly sessionId: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly webCommit: string;
  readonly bundleIntegrityDigest: string;
  getGrantState(): AssistGrantStateLike;
  requestView(req: AssistRestRequestLike): Promise<AssistRestResponseLike>;
  requestChange(req: AssistRestRequestLike): Promise<AssistRestResponseLike>;
  requestWriteGrant(reason?: string): Promise<void>;
  downloadExport(kind: AssistExportKindLike, path: string): Promise<AssistExportResultLike>;
  sendLiveFrame(plaintext: Uint8Array): Promise<void>;
  onLiveMessage(listener: (plaintext: Uint8Array<ArrayBuffer>) => void): () => void;
  onGrantStateChange(listener: (state: AssistGrantStateLike) => void): () => void;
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

/**
 * Phase 1 is strictly view-only: even when assist mode is active, mutations
 * are not offered unless a write grant is active (which Phase 1 never issues).
 */
export function isAssistViewOnly(): boolean {
  if (!__ASSIST_DASHBOARD__ || !activeTransport) return false;
  return !activeTransport.getGrantState().granted;
}

export function subscribeAssistMode(listener: () => void): () => void {
  if (!__ASSIST_DASHBOARD__) return () => {};
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Returns the service capability class for (method, path) from
 * src/api/supportCapabilities.json, or null if unmatched (refused locally).
 */
export function getAssistRouteCapability(
  method: string,
  rawPath: string,
): AssistRouteClass | null {
  if (!__ASSIST_DASHBOARD__) return null;
  return matchAssistRouteCapability(method, rawPath);
}

/**
 * Returns true if (method, path) may be sent over the assist tunnel given the
 * current write-grant state. Only View routes (and Change routes when a write
 * grant is active) are permitted; Never and unmatched routes are refused.
 */
export function isAssistRequestAllowed(
  method: string,
  rawPath: string,
  hasWriteGrant = false,
): boolean {
  if (!__ASSIST_DASHBOARD__) return false;
  return isAssistRequestAllowedByCapabilities(method, rawPath, hasWriteGrant);
}

/**
 * Top-level dashboard view ids whose backing routes are SupportView (or
 * read-only subsets of View+Change surfaces) and safe to offer in Phase 1
 * view-only assist mode. Any view not in this set is unreachable in assist mode.
 */
export const ASSIST_ALLOWED_VIEWS = new Set<string>([
  'dashboard',
  'monitoring',
  'diagnostics',
  'cooling',
  'lighting',
  'devices',
  'device',
  'benchmark',
  'profiles',
  'settings',
]);

export function isAssistViewAllowed(view: string | null | undefined): boolean {
  if (!__ASSIST_DASHBOARD__) return true;
  if (!view) return true;
  return ASSIST_ALLOWED_VIEWS.has(view);
}

/**
 * Returns true only on an exact (case-insensitive) match against the service's
 * SupportTopicAllowlist in src/api/supportCapabilities.json.
 */
export function isAssistTopicAllowed(topic: string): boolean {
  if (!__ASSIST_DASHBOARD__) return false;
  return isAssistTopicAllowedByCapabilities(topic);
}
