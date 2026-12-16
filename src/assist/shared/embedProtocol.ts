// Messages between the rep page and the console frame it embeds.
// The secret digits stay in the console origin; only the public bind id,
// the locator and the tab code cross the frame boundary.

import { isLocator4 } from './encoding';

export const CLAIM_REQUEST_TYPE = 'nexus-assist/claim-request';
export const FRAME_STATE_TYPE = 'nexus-assist/frame-state';

export interface ClaimRequestMessage {
  type: typeof CLAIM_REQUEST_TYPE;
  bindId: string;
  locator4: string;
  tabCode: string;
}

/** idle: nothing claimed (or the session is over); busy: a claim is under way; active: dashboard live. */
export type FrameState = 'idle' | 'busy' | 'active';

export interface FrameStateMessage {
  type: typeof FRAME_STATE_TYPE;
  state: FrameState;
}

const BIND_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const TAB_CODE_RE = /^[0-9A-F]{4}-[0-9A-F]{4}$/;

export function isBindId(value: unknown): value is string {
  return typeof value === 'string' && BIND_ID_RE.test(value);
}

export function parseClaimRequest(data: unknown): ClaimRequestMessage | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const keys = Object.keys(d).sort().join(',');
  if (keys !== 'bindId,locator4,tabCode,type') return null;
  if (d.type !== CLAIM_REQUEST_TYPE) return null;
  if (!isBindId(d.bindId) || !isLocator4(d.locator4)) return null;
  if (typeof d.tabCode !== 'string' || !TAB_CODE_RE.test(d.tabCode)) return null;
  return { type: CLAIM_REQUEST_TYPE, bindId: d.bindId, locator4: d.locator4, tabCode: d.tabCode };
}

export function parseFrameState(data: unknown): FrameState | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (Object.keys(d).sort().join(',') !== 'state,type') return null;
  if (d.type !== FRAME_STATE_TYPE) return null;
  return d.state === 'idle' || d.state === 'busy' || d.state === 'active' ? d.state : null;
}

/**
 * A message is trusted only when it comes from exactly the expected window
 * (the frame element's contentWindow, or window.parent) AND the exact
 * expected origin. Both checks: the origin alone would admit any window of
 * that origin, the source alone would admit a navigated frame.
 */
export function isTrustedMessage(
  event: { origin: string; source: unknown },
  expectedOrigin: string,
  expectedSource: unknown,
): boolean {
  return (
    expectedOrigin !== '' &&
    expectedSource != null &&
    event.origin === expectedOrigin &&
    event.source === expectedSource
  );
}

/**
 * Splits the customer's code ("LLLL SSS SSS", spaces and hyphens optional)
 * into the public locator and the secret digits. Runs in the console origin.
 */
export function splitCustomerCode(raw: string): { locator4: string; secret6: string } | null {
  const digits = raw.replace(/[\s-]/g, '');
  if (!/^[0-9]{10}$/.test(digits)) return null;
  return { locator4: digits.slice(0, 4), secret6: digits.slice(4) };
}

/** Display grouping for the code field: LLLL SSS SSS. */
export function formatCustomerCode(raw: string): string {
  const d = raw.replace(/[^0-9]/g, '').slice(0, 10);
  return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 10)].filter(Boolean).join(' ');
}

function normalizeOrigin(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    // Same rule as the server and the rep meta CSP: https, or http on localhost.
    const local = u.hostname === 'localhost' || u.hostname.endsWith('.localhost');
    if (u.username || u.password) return '';
    return u.protocol === 'https:' || (u.protocol === 'http:' && local) ? u.origin : '';
  } catch {
    return '';
  }
}

/**
 * Origin of the console frame, as seen from the rep page. The build-time
 * override covers hosts whose ports differ; otherwise it is the rep host
 * with a `console.` prefix (assist.hellonexus.com ->
 * console.assist.hellonexus.com).
 */
export function resolveConsoleOrigin(
  location: { protocol: string; host: string },
  override?: string,
): string {
  const configured = normalizeOrigin(override);
  if (configured) return configured;
  return normalizeOrigin(`${location.protocol}//console.${location.host}`);
}

/** Origin of the rep page, as seen from the console frame. */
export function resolveRepOrigin(
  location: { protocol: string; host: string },
  override?: string,
): string {
  const configured = normalizeOrigin(override);
  if (configured) return configured;
  if (!location.host.startsWith('console.')) return '';
  return normalizeOrigin(`${location.protocol}//${location.host.slice('console.'.length)}`);
}
