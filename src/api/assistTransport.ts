// Runtime bridge between the separate assist-mode dashboard entry and the
// shared Nexus dashboard code (service.ts, useMultiplexSocket.ts, view-only
// UI gates).
//
// This module intentionally has ZERO imports from src/assist/ so the normal
// dashboard, phone panel, and service-embedded bundles never pull in any
// assist console or crypto code (enforced by securityIsolation.test.ts).
//
// In normal mode (dashboard, phone panel, Pair remote), installAssistTransport
// is never called, so isAssistMode() is always false and every existing code
// path runs untouched.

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
 * Returns a teardown function that clears the transport if it is still active.
 */
export function installAssistTransport(
  transport: AssistTransportLike,
  context: AssistContextLike,
): () => void {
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
  return activeTransport;
}

export function getAssistContext(): AssistContextLike | null {
  return activeContext;
}

export function isAssistMode(): boolean {
  return activeTransport !== null;
}

/**
 * Phase 1 is strictly view-only: even when assist mode is active, mutations
 * are not offered unless a write grant is active (which Phase 1 never issues).
 */
export function isAssistViewOnly(): boolean {
  if (!activeTransport) return false;
  return !activeTransport.getGrantState().granted;
}

export function subscribeAssistMode(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Routes classified as SupportNever in remote-assist-plan/route-capability-map.md.
// The customer's service enforces the authoritative map on every request; this
// client-side filter fails closed early so assist mode never even transmits
// requests for Never surfaces (accounts, onboarding, updates, telemetry,
// firmware, user media, processes, pairing, SDK app code/data, etc.).
const ASSIST_NEVER_EXACT = new Set<string>([
  '/pair',
  '/ready',
  '/service/flash-active',
  '/service/pending-update',
  '/diagnostics/client-mem',
  '/diagnostics/open-logs',
  '/diagnostics/temperatures/apps',
  '/diagnostics/events/open-viewer',
  '/diagnostics/devices/open-manager',
  '/diagnostics/events/clear',
  '/diagnostics/memory/test',
  '/monitoring/process-info',
  '/monitoring/process-kill',
  '/monitoring/process-open-location',
  '/monitoring/history/apps',
  '/monitoring/privacy',
  '/monitoring/process-icon',
  '/panel/host-name',
  '/panel/desktop-wallpaper',
  '/system/pick-path',
  '/system/open-path',
  '/system/open-url',
  '/system/open-settings',
  '/system/open-task-manager',
  '/system/launch-uri',
  '/system/screen-capture',
  '/lighting/output',
  '/lighting/screen/preview',
  '/lighting/headless-start',
  '/lighting/audio-output',
  '/lighting/studio-live',
]);

const ASSIST_NEVER_PREFIXES: readonly string[] = [
  '/cloud/',
  '/onboarding',
  '/update',
  '/service/',
  '/telemetry',
  '/migration/',
  '/dev/',
  '/start',
  '/pawnio',
  '/gallery',
  '/media',
  '/deck',
  '/streamdeck',
  '/transfer',
  '/webcam',
  '/hotkeys',
  '/api/fps',
  '/api/media',
  '/api/screentime',
  '/shortcuts',
  '/api/steam',
  '/api/discord',
  '/api/twitch',
  '/api/obs',
  '/api/weather',
  '/api/stock',
  '/api/klipy',
  '/api/focus',
  '/api/reminders',
  '/api/calendar',
  '/home-assistant',
  '/smart-lights',
  '/ai',
  '/mcp',
  '/sentry',
  '/rtc',
  '/panel/phone',
  '/devices/firmware',
  '/overlay',
  '/perf-overlay',
  '/session',
  '/system/audio',
  '/system/mixer',
  '/system/mic',
  '/system/volume',
  '/system/soundpad',
  '/system/input',
  '/system/power',
  '/system/radios',
];

function stripQueryAndHash(rawPath: string): string {
  const q = rawPath.indexOf('?');
  const h = rawPath.indexOf('#');
  let end = rawPath.length;
  if (q !== -1 && q < end) end = q;
  if (h !== -1 && h < end) end = h;
  return rawPath.slice(0, end);
}

/**
 * Returns true if the given service route path is classified as SupportNever
 * and must never be requested in assist mode.
 */
export function isAssistNeverPath(rawPath: string): boolean {
  const path = stripQueryAndHash(rawPath);
  if (path === '/cloud') return true;
  if (ASSIST_NEVER_EXACT.has(path)) return true;
  if (path === '/apps-api' || path.startsWith('/apps-api/')) {
    // Route map: View for installed list only; all other /apps-api routes are Never.
    return path !== '/apps-api/installed';
  }
  for (const prefix of ASSIST_NEVER_PREFIXES) {
    if (path === prefix || path.startsWith(prefix)) return true;
  }
  return false;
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
  if (!view) return true;
  return ASSIST_ALLOWED_VIEWS.has(view);
}

/**
 * WebSocket multiplex topics permitted in assist mode (mirrors the service's
 * SupportTopicAllowlist). Never topics (pairing, hotkeys, media, screentime,
 * notifications, app-data, streamdeck, cloud, etc.) are filtered client-side
 * as well as server-side.
 */
const ASSIST_ALLOWED_TOPIC_PREFIXES: readonly string[] = [
  'sensors',
  'monitoring',
  'cooling',
  'lighting',
  'devices',
  'displays',
  'diagnostics',
  'system',
  'profiles',
  'conflicts',
  'service',
  'panel',
];

const ASSIST_DENIED_TOPICS = new Set<string>([
  'streamdeck',
  'pairing',
  'hotkeys',
  'media',
  'screentime',
  'notifications',
  'cloud',
  'transfer',
  'fps',
  'obs',
  'discord',
  'twitch',
  'steam',
  'weather',
  'calendar',
  'reminders',
  'focus',
  'apps',
]);

export function isAssistTopicAllowed(topic: string): boolean {
  const head = topic.split(':')[0]?.split('/')[0] ?? topic;
  if (ASSIST_DENIED_TOPICS.has(topic) || ASSIST_DENIED_TOPICS.has(head)) {
    return false;
  }
  return ASSIST_ALLOWED_TOPIC_PREFIXES.some(
    (prefix) => topic === prefix || topic.startsWith(`${prefix}:`) || topic.startsWith(`${prefix}/`),
  );
}
