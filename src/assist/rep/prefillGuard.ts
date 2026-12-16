// Prefill rejection guard for assist.hellonexus.com (Spec Section 3.4 step 2).
//
// Rejects any externally supplied bind_id (or claim parameters) from URL query,
// URL fragment, or window postMessage, strips disallowed query/fragment data
// from the address bar, and signals the UI to warn the rep.

export type PrefillRejectionSource = 'query' | 'fragment' | 'postMessage';

export interface PrefillInspectionResult {
  rejected: boolean;
  sources: PrefillRejectionSource[];
}

const DISALLOWED_PARAM_NAMES = new Set([
  'bind_id',
  'bindid',
  'bind',
  'locator_4',
  'locator4',
  'locator',
  'code',
  'prs',
  'claim_redeem_code',
  'redeem_code',
]);

function hasDisallowedParam(raw: string): boolean {
  const trimmed = raw.replace(/^[?#]/, '').trim();
  if (!trimmed) return false;
  const params = new URLSearchParams(trimmed);
  for (const key of params.keys()) {
    if (DISALLOWED_PARAM_NAMES.has(key.toLowerCase())) {
      return true;
    }
  }
  // Also reject bare fragment values that look like a 22-char base64url bind_id.
  if (!trimmed.includes('=') && /^[A-Za-z0-9_-]{16,32}$/.test(trimmed)) {
    return true;
  }
  return false;
}

export function inspectLocationForPrefill(loc: {
  search: string;
  hash: string;
}): PrefillInspectionResult {
  const sources: PrefillRejectionSource[] = [];
  if (hasDisallowedParam(loc.search)) {
    sources.push('query');
  }
  if (hasDisallowedParam(loc.hash)) {
    sources.push('fragment');
  }
  return { rejected: sources.length > 0, sources };
}

const MAX_POSTMESSAGE_DEPTH = 6;
const BARE_BIND_ID_RE = /^[A-Za-z0-9_-]{16,32}$/;

export function isSuspiciousPostMessage(data: unknown, depth = 0): boolean {
  if (depth > MAX_POSTMESSAGE_DEPTH) {
    return false;
  }
  if (typeof data === 'string') {
    const trimmed = data.trim();
    const lower = trimmed.toLowerCase();
    return (
      lower.includes('bind_id') ||
      lower.includes('bindid') ||
      lower.includes('locator_4') ||
      lower.includes('claim_redeem_code') ||
      BARE_BIND_ID_RE.test(trimmed)
    );
  }
  if (Array.isArray(data)) {
    return data.some((item) => isSuspiciousPostMessage(item, depth + 1));
  }
  if (data && typeof data === 'object') {
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (DISALLOWED_PARAM_NAMES.has(key.toLowerCase())) {
        return true;
      }
      if (isSuspiciousPostMessage(value, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Inspects window.location for disallowed prefill params, scrubs the URL via
 * history.replaceState if any were present, and attaches a window message
 * listener that rejects external bind_id / claim postMessages.
 */
export function installPrefillGuard(
  onReject: (source: PrefillRejectionSource) => void,
  win: Window = window,
  /**
   * Messages for which this returns true are exempt: they come from the
   * console frame this page embeds itself (exact origin and exact frame
   * window). Everything else carrying a bind_id or claim field is rejected.
   */
  isEmbeddedFrameMessage: (event: MessageEvent) => boolean = () => false,
): () => void {
  const initial = inspectLocationForPrefill(win.location);
  if (initial.rejected) {
    try {
      const cleanUrl = `${win.location.origin}${win.location.pathname}`;
      win.history.replaceState(null, '', cleanUrl);
    } catch {
      // Ignore history restriction in sandboxed environments.
    }
    for (const src of initial.sources) {
      onReject(src);
    }
  }

  const handleMessage = (event: MessageEvent) => {
    if (isEmbeddedFrameMessage(event)) return;
    if (isSuspiciousPostMessage(event.data)) {
      onReject('postMessage');
    }
  };

  win.addEventListener('message', handleMessage);
  return () => {
    win.removeEventListener('message', handleMessage);
  };
}
