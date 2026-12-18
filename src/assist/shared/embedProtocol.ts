// Messages between the rep page and the console frame it embeds. The secret digits never leave the
// console origin, and the rep's account token never enters it.

import { isLocator4 } from './encoding';

export const CLAIM_REQUEST_TYPE = 'nexus-assist/claim-request';
export const CLAIM_GRANTED_TYPE = 'nexus-assist/claim-granted';
export const FRAME_STATE_TYPE = 'nexus-assist/frame-state';
export const FRAME_HEIGHT_TYPE = 'nexus-assist/frame-height';

export interface ClaimRequestMessage {
  type: typeof CLAIM_REQUEST_TYPE;
  locator4: string;
  /** Base64url of the console key's 91-byte P-256 SPKI DER. */
  consoleKeySpkiDer: string;
}

export interface ClaimGrantedMessage {
  type: typeof CLAIM_GRANTED_TYPE;
  grant: unknown;
}

/** idle: nothing claimed (or the session is over); busy: a claim is under way; active: dashboard live. */
export type FrameState = 'idle' | 'busy' | 'active';

export interface FrameStateMessage {
  type: typeof FRAME_STATE_TYPE;
  state: FrameState;
}

/** The height the console's forms need, in CSS pixels. */
export interface FrameHeightMessage {
  type: typeof FRAME_HEIGHT_TYPE;
  height: number;
}

const FRAME_HEIGHT_MAX = 2000;
const CONSOLE_KEY_RE = /^[A-Za-z0-9_-]{122}$/;

export function parseClaimRequest(data: unknown): ClaimRequestMessage | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (Object.keys(d).sort().join(',') !== 'consoleKeySpkiDer,locator4,type') return null;
  if (d.type !== CLAIM_REQUEST_TYPE || !isLocator4(d.locator4)) return null;
  if (typeof d.consoleKeySpkiDer !== 'string' || !CONSOLE_KEY_RE.test(d.consoleKeySpkiDer)) return null;
  return { type: CLAIM_REQUEST_TYPE, locator4: d.locator4, consoleKeySpkiDer: d.consoleKeySpkiDer };
}

/** Returns the grant from a claim-granted message; the caller checks its fields. */
export function parseClaimGranted(data: unknown): { grant: Record<string, unknown> } | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (Object.keys(d).sort().join(',') !== 'grant,type' || d.type !== CLAIM_GRANTED_TYPE) return null;
  if (!d.grant || typeof d.grant !== 'object' || Array.isArray(d.grant)) return null;
  return { grant: d.grant as Record<string, unknown> };
}

export function parseFrameState(data: unknown): FrameState | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (Object.keys(d).sort().join(',') !== 'state,type') return null;
  if (d.type !== FRAME_STATE_TYPE) return null;
  return d.state === 'idle' || d.state === 'busy' || d.state === 'active' ? d.state : null;
}

export function parseFrameHeight(data: unknown): number | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (Object.keys(d).sort().join(',') !== 'height,type' || d.type !== FRAME_HEIGHT_TYPE) return null;
  return Number.isInteger(d.height) && (d.height as number) > 0 && (d.height as number) <= FRAME_HEIGHT_MAX
    ? (d.height as number)
    : null;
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

const REP_LABEL = 'assist.';
const CONSOLE_LABEL = 'assist-console.';

/** Origin of the console frame, as seen from the rep page: assist.X embeds assist-console.X. */
export function resolveConsoleOrigin(
  location: { protocol: string; host: string },
  override?: string,
): string {
  const configured = normalizeOrigin(override);
  if (configured) return configured;
  if (!location.host.startsWith(REP_LABEL)) return '';
  return normalizeOrigin(`${location.protocol}//${CONSOLE_LABEL}${location.host.slice(REP_LABEL.length)}`);
}

/** Origin of the rep page, as seen from the console frame. */
export function resolveRepOrigin(
  location: { protocol: string; host: string },
  override?: string,
): string {
  const configured = normalizeOrigin(override);
  if (configured) return configured;
  if (!location.host.startsWith(CONSOLE_LABEL)) return '';
  return normalizeOrigin(`${location.protocol}//${REP_LABEL}${location.host.slice(CONSOLE_LABEL.length)}`);
}
