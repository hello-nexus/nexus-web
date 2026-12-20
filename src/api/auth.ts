// Auth token management. Calls GET /pair once to obtain the local service token,
// caches in localStorage, and exposes it for all API calls.
// Auto-re-pairs on 401 (handles service restarts that generate a new token).

import { isForceLanMode, isRemoteOrigin, loopbackFetchInit, resolveHttp } from './service';

const TOKEN_KEY = 'nexus_token';
const PHONE_TOKEN_KEY = 'nexus_phone_token';

let cached: string | null = null;

interface PairRefusal { code?: string; supportedBrowsers?: string[] }

// Supported browser names from the service's last /pair refusal of this
// browser; null while pairing has not been refused for that reason.
let unsupportedBrowser: string[] | null = null;
const unsupportedBrowserListeners = new Set<() => void>();

function setUnsupportedBrowser(next: string[] | null): void {
  if (next === unsupportedBrowser) return;
  unsupportedBrowser = next;
  unsupportedBrowserListeners.forEach(l => l());
}

export function getUnsupportedBrowser(): string[] | null {
  return unsupportedBrowser;
}

export function subscribeUnsupportedBrowser(listener: () => void): () => void {
  unsupportedBrowserListeners.add(listener);
  return () => unsupportedBrowserListeners.delete(listener);
}
let pairingPromise: Promise<string> | null = null;

export async function getToken(): Promise<string> {
  if (cached) return cached;

  const stored = localStorage.getItem(TOKEN_KEY);
  if (stored) {
    cached = stored;
    return cached;
  }

  const phoneStored = localStorage.getItem(PHONE_TOKEN_KEY);
  if (phoneStored) {
    cached = phoneStored;
    localStorage.setItem(TOKEN_KEY, phoneStored);
    return cached;
  }

  return pair();
}

/** Called when a request gets 401 - clear stale token and re-pair. */
export async function handleUnauthorized(): Promise<string> {
  cached = null;
  localStorage.removeItem(TOKEN_KEY);
  const phoneStored = localStorage.getItem(PHONE_TOKEN_KEY);
  if (phoneStored) {
    cached = phoneStored;
    return cached;
  }
  return pair();
}

export function storePhoneToken(token: string): void {
  setUnsupportedBrowser(null);
  cached = token;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(PHONE_TOKEN_KEY, token);
}

/**
 * Synchronous "do we already hold a session token?" check. True when a token is
 * cached in memory or persisted in localStorage. Used by the fetch layer to
 * decide, on a remote origin, whether the relay rid can be derived yet (no
 * token ⇒ nothing to tunnel with). Reads only - never triggers a pair.
 */
export function hasSessionToken(): boolean {
  if (cached) return true;
  if (typeof localStorage === 'undefined') return false;
  return Boolean(localStorage.getItem(TOKEN_KEY) || localStorage.getItem(PHONE_TOKEN_KEY));
}

/**
 * Synchronous best-effort token read for building authenticated asset URLs that
 * can't carry a Bearer header (a panel-background <video>/<img> src). Mirrors
 * the WS URL's ?token= scheme. Returns the in-memory/localStorage token or null;
 * never pairs.
 */
export function getTokenSync(): string | null {
  if (cached) return cached;
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY) ?? localStorage.getItem(PHONE_TOKEN_KEY);
}

async function pair(): Promise<string> {
  if (pairingPromise) return pairingPromise; // wait for in-progress pair
  pairingPromise = doPair();
  return pairingPromise;
}

async function doPair(): Promise<string> {
  // The local /pair mint is a LAN/desktop affordance against the service's own
  // origin. On a REMOTE origin (hellonexus.com) resolveHttp('/pair') points at
  // http://localhost - the phone, not the PC, and mixed-content-blocked. A
  // remote phone gets its token via the relay claim (storePhoneToken), never
  // here, so don't fire a doomed localhost request: report "no token".
  // Exception: the detected-desktop case (forceLanMode) - http://localhost really
  // is this machine's own service, so /pair mints the loopback token here too.
  if (isRemoteOrigin && !isForceLanMode()) return '';
  try {
    const response = await fetch(resolveHttp('/pair'), loopbackFetchInit);
    if (response.ok) {
      const data = await response.json();
      cached = data.token;
      localStorage.setItem(TOKEN_KEY, cached!);
      setUnsupportedBrowser(null);
      return cached!;
    }
    if (response.status === 403) {
      const body = await response.json().catch(() => null) as PairRefusal | null;
      if (body?.code === 'unsupported_browser') {
        setUnsupportedBrowser(Array.isArray(body.supportedBrowsers) ? body.supportedBrowsers : []);
      }
    }
  } catch {
    // Service not reachable yet.
  } finally {
    pairingPromise = null;
  }
  return '';
}

export function clearToken(): void {
  cached = null;
  localStorage.removeItem(TOKEN_KEY);
}
