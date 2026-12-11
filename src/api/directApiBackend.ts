// AuthBackend adapter for the public website (hellonexus.com): talks to
// api.hellonexus.com directly, no local Nexus service involved. The browser
// is the token holder here (unlike the in-app LocalServiceBackend, where
// nexus-service holds the tokens): the access token always lives in memory
// only (cleared on reload). On a hosted-web origin (isWebCookieMode - the
// hellonexus.com domain tree, plus its local dev-server equivalent) the
// refresh token lives in a HttpOnly cookie the server sets and reads - it
// never reaches JS, so localStorage stays untouched; every such request
// carries the X-Nexus-Auth: web header + credentials:'include'. Every other
// origin (the embedded desktop SPA, a paired-phone LAN host) keeps the
// refresh token in localStorage, the original body-token flow, byte for
// byte. Every authed call retries exactly once after a silent refresh on a
// 401. A device-grant recovery poll (grantId + deviceSecret, generated in the
// browser) mirrors nexus-service's CloudAccountService.StartRecoveryAsync,
// since the browser has to remember its own grant across page polls instead
// of a server process holding it.

import { clearAccountHint } from './accountHint';
import {
  billingErrorCode,
  type BillingBackend, type BillingConfig, type BillingEmbedSession, type BillingInvoice, type BillingMe, type BillingResult, type BillingUrl,
} from './billingBackend';
import type {
  AccountBuild, AccountCheck, AccountDeviceItem, AuthAccount, AuthAvatar, AuthBackend, AuthDeleteResponse, AuthDeviceUpsertResponse, AuthEnvelope,
  AuthLoginResponse, SharedBuild, AuthPasswordResponse, AuthRegisterResponse, AuthUsernameResponse,
} from './authBackend';

// A build call that takes longer is dropped and tried again later.
const BUILD_TIMEOUT_MS = 20000;

const DEFAULT_API = 'https://api.hellonexus.com';
const BASE = import.meta.env.VITE_API_URL ?? DEFAULT_API;
const API_ORIGIN = new URL(BASE).origin;

const REFRESH_STORAGE_KEY = 'nexus_direct_refresh_token';
const RECOVERY_GRANT_STORAGE_KEY = 'nexus_direct_recovery_grant';

const ACCESS_TOKEN_LIFETIME_MS = 15 * 60 * 1000;
const REFRESH_SKEW_MS = 45 * 1000;

// nexus-api's CORS allow-list (STATIC_ORIGINS in main.ts) is the actual
// security boundary; this only decides which client-side flow to use, so it
// mirrors that list's dev entry. hellonexus.com and every subdomain (incl.
// my.) opt in; anything else - the embedded desktop SPA on :9400/:9443, a
// paired-phone LAN host, an unlisted dev port - stays on the body-token flow.
const WEB_COOKIE_DEV_HOSTNAME = 'localhost';
const WEB_COOKIE_DEV_PORT = '5173';

/** True when this page should use the cross-origin cookie session instead of a body-carried refresh token. */
export function isWebCookieMode(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  if (host === 'hellonexus.com' || host.endsWith('.hellonexus.com')) return true;
  return host === WEB_COOKIE_DEV_HOSTNAME && window.location.port === WEB_COOKIE_DEV_PORT;
}

// The custom header forces a CORS preflight, so it is only ever attached in
// cookie mode - everywhere else the request stays a CORS-simple request.
function authHeaders(cookieMode: boolean, base: Record<string, string>): Record<string, string> {
  return cookieMode ? { ...base, 'X-Nexus-Auth': 'web' } : base;
}

function fetchCredentials(cookieMode: boolean): RequestCredentials | undefined {
  return cookieMode ? 'include' : undefined;
}

interface ApiPublicAccount {
  id: string;
  email: string;
  emailVerified: boolean;
  username: string;
  isPrivate: boolean;
  avatar: AuthAvatar | null;
  createdAt: string;
}

interface ApiAuthSession {
  accessToken: string;
  // Web-flagged (cookie-mode) responses omit this - the session cookie
  // carries it instead.
  refreshToken?: string;
  account: ApiPublicAccount;
}

interface ApiErrorBody {
  code?: string;
  message?: string | string[];
  retryAt?: string;
  email?: string;
}

let accessToken: string | null = null;
let accessTokenExpiresAt = 0;
let cachedAccount: AuthAccount | null = null;
let refreshInFlight: Promise<string | null> | null = null;

function mapAccount(pub: ApiPublicAccount): AuthAccount {
  return {
    accountId: pub.id,
    email: pub.email,
    username: pub.username,
    avatar: pub.avatar,
    isPrivate: pub.isPrivate,
    emailVerified: pub.emailVerified,
  };
}

// Safari private-mode / a full storage quota can make localStorage throw on
// write; that must never surface as an unhandled rejection out of login()/
// refresh()/deleteAccount() and strand a caller's loading state - the
// in-memory session still works for the rest of this page load either way.
function getStoredRefreshToken(): string | null {
  try {
    return localStorage.getItem(REFRESH_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredRefreshToken(token: string): void {
  try {
    localStorage.setItem(REFRESH_STORAGE_KEY, token);
  } catch {
    // storage unavailable - the in-memory access token still works for this page load
  }
}

function clearStoredRefreshToken(): void {
  try {
    localStorage.removeItem(REFRESH_STORAGE_KEY);
  } catch {
    // storage unavailable - nothing durable to clear
  }
}

function clearStoredRecoveryGrant(): void {
  try {
    sessionStorage.removeItem(RECOVERY_GRANT_STORAGE_KEY);
  } catch {
    // storage unavailable - nothing durable to clear
  }
}

function readStoredRecoveryGrant(): { grantId: string; deviceSecret: string } | null {
  const stored = sessionStorage.getItem(RECOVERY_GRANT_STORAGE_KEY);
  if (!stored) return null;
  try {
    return JSON.parse(stored) as { grantId: string; deviceSecret: string };
  } catch {
    sessionStorage.removeItem(RECOVERY_GRANT_STORAGE_KEY);
    return null;
  }
}

interface RecoveryPollBody {
  status: 'pending' | 'expired' | 'approved';
  accessToken?: string;
  refreshToken?: string;
  account?: ApiPublicAccount;
}

// A cookie-mode (web-flagged) approval omits refreshToken - the cookie
// carries it instead, same as login/refresh; the body flow still requires
// one, so a malformed body-flow response doesn't report a signed-in state
// with nothing durable behind it.
function applyApprovedRecovery(data: RecoveryPollBody, cookieMode: boolean): boolean {
  if (data.status !== 'approved' || !data.accessToken || !data.account || (!cookieMode && !data.refreshToken)) {
    return false;
  }
  applySession({ accessToken: data.accessToken, refreshToken: data.refreshToken, account: data.account }, cookieMode);
  sessionStorage.removeItem(RECOVERY_GRANT_STORAGE_KEY);
  return true;
}

// The refresh token is written before the access token is cached: a crash
// between the two lines must never leave the session with neither a usable
// access token nor the (now server-rotated) refresh token. cookieMode gates
// the write explicitly - the token must never reach localStorage on a
// hosted-web origin, even if a future server response shape were to carry
// one unexpectedly.
function applySession(session: ApiAuthSession, cookieMode: boolean): void {
  lastRefresh = 'ok';
  if (!cookieMode && session.refreshToken) setStoredRefreshToken(session.refreshToken);
  accessToken = session.accessToken;
  accessTokenExpiresAt = Date.now() + ACCESS_TOKEN_LIFETIME_MS;
  cachedAccount = mapAccount(session.account);
}

function clearSession(): void {
  clearStoredRefreshToken();
  accessToken = null;
  accessTokenExpiresAt = 0;
  cachedAccount = null;
  clearAccountHint();
}

async function tryParseJson<T>(res: Response): Promise<T | null> {
  try {
    return await res.json() as T;
  } catch {
    return null;
  }
}

// Mirrors nexus-service's CloudApiClient.ReadErrorAsync -> CloudRoutes'
// CloudApiFailure: prefer the machine code, fall back to the raw message
// (NestJS ships a plain string for some 401/403s, no code), then a generic
// fallback. Keeps accountErrors.ts's msg-keyed mapping working unmodified
// against either backend.
async function buildErrorBody<T extends AuthEnvelope>(res: Response): Promise<T> {
  const parsed = await tryParseJson<ApiErrorBody>(res);
  const message = Array.isArray(parsed?.message) ? parsed.message[0] : parsed?.message;
  const envelope = { error: true, msg: parsed?.code ?? message ?? 'request_failed' } as T;
  if (parsed?.retryAt) (envelope as AuthUsernameResponse).retryAt = parsed.retryAt;
  if (parsed?.email) (envelope as AuthLoginResponse).email = parsed.email;
  return envelope;
}

// Byte length is chosen so the base64 encoding needs no padding characters.
function generateDeviceSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_');
}

async function getAccessToken(): Promise<string | null> {
  if (accessToken && Date.now() < accessTokenExpiresAt - REFRESH_SKEW_MS) return accessToken;
  return refreshAccessToken();
}

function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    // Tabs share one session cookie and the api rotates it per refresh, so refreshes from several tabs at once would race
    // and sign the user out. They take turns; each one then uses the cookie the previous one left.
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    refreshInFlight = (locks ? locks.request('nexus-auth-refresh', doRefresh) : doRefresh()).finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

// Body flow (cookieMode false): needs a stored token, sends it in the body,
// gets a rotated one back - unchanged from before cookie mode existed.
// Cookie flow: the session cookie is HttpOnly, so JS can't check for one
// first - every call here doubles as the bootstrap-on-load probe, with a bare body.
// How the last refresh ended, so a failed session check can tell "no session" from "could not ask".
let lastRefresh: 'ok' | 'noSession' | 'failed' = 'ok';

// Read through a function: the check sets the outcome before a refresh it may start, so the compiler cannot see the change.
const refreshOutcome = () => lastRefresh;

async function doRefresh(): Promise<string | null> {
  const cookieMode = isWebCookieMode();
  const stored = cookieMode ? null : getStoredRefreshToken();
  if (!cookieMode && !stored) {
    lastRefresh = 'noSession';
    return null;
  }
  // A stalled refresh would hold the cross-tab refresh lock for every tab; it is dropped as a failure, not a sign-out.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BUILD_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      headers: authHeaders(cookieMode, { 'Content-Type': 'application/json' }),
      credentials: fetchCredentials(cookieMode),
      body: JSON.stringify(stored ? { refreshToken: stored } : {}),
      signal: controller.signal,
    });
    if (!res.ok) {
      // A definitive rejection means the token or cookie this call carried is not a live session; a 5xx/network
      // blip is not.
      // 400 is the api's answer to a web refresh with no session cookie at all: no session, like a refused one.
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        lastRefresh = 'noSession';
        clearSession();
      } else {
        lastRefresh = 'failed';
      }
      return null;
    }
    const session = await tryParseJson<ApiAuthSession>(res);
    if (!session) {
      lastRefresh = 'failed';
      return null;
    }
    applySession(session, cookieMode);
    lastRefresh = 'ok';
    return accessToken;
  } catch {
    lastRefresh = 'failed';
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type AuthedBody = { json: unknown } | { form: FormData } | undefined;

interface AuthedOptions {
  /** Send only if the token to be sent belongs to this account (its `sub`); otherwise answer wrongAccount without sending. */
  expectAccount?: string;
  /** Abort a request that takes longer, so a hung connection never holds its caller. */
  timeoutMs?: number;
}

const WRONG_ACCOUNT = 'x-nexus-wrong-account';
const wrongAccountResponse = (): Response => new Response(null, { status: 401, headers: { [WRONG_ACCOUNT]: '1' } });
const isWrongAccount = (res: Response | null): boolean => res?.headers.get(WRONG_ACCOUNT) === '1';

// The account a token was issued to. A token that cannot be read has no known owner and is not held against anyone.
function tokenSubject(token: string): string | null {
  try {
    const payload = token.split('.')[1];
    const sub: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).sub;
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

const belongsToOther = (token: string, expect: string | undefined): boolean => {
  const sub = expect ? tokenSubject(token) : null;
  return sub !== null && sub !== expect;
};

async function authedRequest(path: string, method: string, body?: AuthedBody, options: AuthedOptions = {}): Promise<Response | null> {
  const attempt = async (token: string): Promise<Response> => {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    let payload: BodyInit | undefined;
    if (body && 'json' in body) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body.json);
    } else if (body && 'form' in body) {
      payload = body.form;
    }
    const controller = options.timeoutMs ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), options.timeoutMs) : null;
    try {
      const res = await fetch(`${BASE}${path}`, { method, headers, body: payload, ...(controller ? { signal: controller.signal } : {}) });
      if (!controller) return res;
      // The timeout covers the body too: it is read here, while the timer runs, and handed on as a finished response.
      const bytes = await res.arrayBuffer();
      const empty = res.status === 204 || res.status === 205 || res.status === 304;
      return new Response(empty ? null : bytes, { status: res.status, statusText: res.statusText, headers: res.headers });
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  };
  try {
    const token = await getAccessToken();
    if (!token) return null;
    if (belongsToOther(token, options.expectAccount)) return wrongAccountResponse();
    let res = await attempt(token);
    if (res.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed) {
        if (belongsToOther(refreshed, options.expectAccount)) return wrongAccountResponse();
        res = await attempt(refreshed);
      }
    }
    return res;
  } catch {
    return null;
  }
}

async function toEnvelopeResult<T extends AuthEnvelope>(res: Response | null): Promise<{ status: number; body: T | null }> {
  if (!res) return { status: 0, body: null };
  if (res.ok) {
    const body = await tryParseJson<T>(res);
    return { status: res.status, body: body ?? ({ error: false } as T) };
  }
  return { status: res.status, body: await buildErrorBody<T>(res) };
}

/** The last-known signed-in account (from login/refresh/recovery), or null. Read by the public pages' post-auth redirect without an extra round trip. */
export function getCachedAccount(): AuthAccount | null {
  return cachedAccount;
}

export const directApiBackend: AuthBackend = {
  login: async (identifier, password) => {
    const cookieMode = isWebCookieMode();
    let res: Response;
    try {
      res = await fetch(`${BASE}/auth/login`, {
        method: 'POST',
        headers: authHeaders(cookieMode, { 'Content-Type': 'application/json' }),
        credentials: fetchCredentials(cookieMode),
        body: JSON.stringify({ identifier, password }),
      });
    } catch {
      return { status: 0, body: null };
    }
    if (res.ok) {
      const session = await tryParseJson<ApiAuthSession>(res);
      if (!session) return { status: res.status, body: null };
      applySession(session, cookieMode);
      return { status: res.status, body: { error: false, ...mapAccount(session.account) } };
    }
    return { status: res.status, body: await buildErrorBody<AuthLoginResponse>(res) };
  },

  register: async (email, password, username) => {
    let res: Response;
    try {
      res = await fetch(`${BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, username }),
      });
    } catch {
      return { status: 0, body: null };
    }
    if (res.ok) return { status: res.status, body: { error: false } };
    return { status: res.status, body: await buildErrorBody<AuthRegisterResponse>(res) };
  },

  resendVerification: async (email) => {
    try {
      const res = await fetch(`${BASE}/auth/verify/resend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.ok) return 'ok';
      return res.status === 429 ? 'rate_limited' : 'failed';
    } catch {
      return 'failed';
    }
  },

  logout: async () => {
    const cookieMode = isWebCookieMode();
    const stored = getStoredRefreshToken();
    try {
      const headers = authHeaders(cookieMode, { 'Content-Type': 'application/json' });
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      await fetch(`${BASE}/auth/logout`, {
        method: 'POST',
        headers,
        credentials: fetchCredentials(cookieMode),
        // Cookie mode never sends a body token - the server reads (and
        // clears) the session cookie itself.
        body: JSON.stringify(!cookieMode && stored ? { refreshToken: stored } : {}),
      });
    } catch {
      // best-effort: the local session clears below regardless
    }
    clearSession();
  },

  getAccount: async () => {
    const res = await authedRequest('/account/me', 'GET');
    if (!res?.ok) return null;
    const account = await tryParseJson<ApiPublicAccount>(res);
    if (!account) return null;
    cachedAccount = mapAccount(account);
    return cachedAccount;
  },

  checkAccount: async (): Promise<AccountCheck> => {
    // Not known to be refused until a refresh in this check says so.
    lastRefresh = 'failed';
    const res = await authedRequest('/account/me', 'GET');
    if (res?.ok) {
      const account = await tryParseJson<ApiPublicAccount>(res);
      if (account) {
        cachedAccount = mapAccount(account);
        return { state: 'signedIn', account: cachedAccount };
      }
      return { state: 'unreachable' };
    }
    // Signed out only when the refresh itself answered that there is no session; a 5xx, 429, network failure or any
    // other answer proves nothing.
    return { state: !res && refreshOutcome() === 'noSession' ? 'signedOut' : 'unreachable' };
  },

  recoveryStart: async (email) => {
    const grantId = crypto.randomUUID();
    const deviceSecret = generateDeviceSecret();
    // In cookie mode the api answers with a recovery cookie, which is how the
    // link opened later in this same browser signs in without a code.
    const cookieMode = isWebCookieMode();
    try {
      const res = await fetch(`${BASE}/auth/recovery/start`, {
        method: 'POST',
        headers: authHeaders(cookieMode, { 'Content-Type': 'application/json' }),
        credentials: fetchCredentials(cookieMode),
        body: JSON.stringify({ email, grantId, deviceSecret }),
      });
      if (!res.ok) return false;
    } catch {
      return false;
    }
    sessionStorage.setItem(RECOVERY_GRANT_STORAGE_KEY, JSON.stringify({ grantId, deviceSecret }));
    return true;
  },

  recoverySubmitCode: async (code) => {
    const grant = readStoredRecoveryGrant();
    if (!grant) return 'failed';
    const cookieMode = isWebCookieMode();
    let res: Response;
    try {
      res = await fetch(`${BASE}/auth/recovery/poll`, {
        method: 'POST',
        headers: authHeaders(cookieMode, { 'Content-Type': 'application/json' }),
        credentials: fetchCredentials(cookieMode),
        body: JSON.stringify({ ...grant, code }),
      });
    } catch {
      return 'failed';
    }
    if (!res.ok) {
      const err = await tryParseJson<{ code?: string }>(res);
      if (err?.code === 'code_mismatch') return 'mismatch';
      // Only spent guesses end the grant; a throttle or server error leaves it
      // for the next try and for the status poll.
      if (err?.code !== 'code_attempts_exhausted') return 'failed';
      sessionStorage.removeItem(RECOVERY_GRANT_STORAGE_KEY);
      return 'exhausted';
    }
    const data = await tryParseJson<RecoveryPollBody>(res);
    return data && applyApprovedRecovery(data, cookieMode) ? 'ok' : 'failed';
  },

  recoveryCancel: () => clearStoredRecoveryGrant(),

  recoveryStatus: async () => {
    const grant = readStoredRecoveryGrant();
    if (!grant) return null;
    const cookieMode = isWebCookieMode();
    let res: Response;
    try {
      res = await fetch(`${BASE}/auth/recovery/poll`, {
        method: 'POST',
        headers: authHeaders(cookieMode, { 'Content-Type': 'application/json' }),
        credentials: fetchCredentials(cookieMode),
        body: JSON.stringify(grant),
      });
    } catch {
      return null;
    }
    if (!res.ok) {
      // Only a refused grant (wrong device secret, disabled account) ends the
      // flow; a throttle or server error is retried on the next tick.
      if (res.status !== 401 && res.status !== 403) return null;
      sessionStorage.removeItem(RECOVERY_GRANT_STORAGE_KEY);
      return { status: 'expired' };
    }
    const data = await tryParseJson<RecoveryPollBody>(res);
    if (!data) return null;
    if (applyApprovedRecovery(data, cookieMode)) return { status: 'approved' };
    if (data.status === 'expired') sessionStorage.removeItem(RECOVERY_GRANT_STORAGE_KEY);
    return { status: data.status };
  },

  changePassword: async (currentPassword, newPassword) => {
    const res = await authedRequest('/account/password', 'POST', { json: { currentPassword, newPassword } });
    return toEnvelopeResult<AuthPasswordResponse>(res);
  },

  changeUsername: async (username) => {
    const res = await authedRequest('/account/username', 'POST', { json: { username } });
    if (res?.ok) {
      const account = await tryParseJson<ApiPublicAccount>(res);
      if (account) cachedAccount = mapAccount(account);
    }
    return toEnvelopeResult<AuthUsernameResponse>(res);
  },

  setPrivate: async (isPrivate) => {
    const res = await authedRequest('/account', 'PATCH', { json: { isPrivate } });
    if (res?.ok) {
      const account = await tryParseJson<ApiPublicAccount>(res);
      if (account) cachedAccount = mapAccount(account);
    }
    return Boolean(res?.ok);
  },

  deleteAccount: async (currentPassword) => {
    const res = await authedRequest('/account', 'DELETE', { json: { currentPassword } });
    const result = await toEnvelopeResult<AuthDeleteResponse>(res);
    if (result.status >= 200 && result.status < 300) clearSession();
    return result;
  },

  uploadAvatar: async (blob) => {
    const form = new FormData();
    form.append('file', blob, 'avatar.png');
    const res = await authedRequest('/account/avatar', 'POST', { form });
    if (!res?.ok) return null;
    const avatar = await tryParseJson<AuthAvatar>(res);
    if (avatar && cachedAccount) cachedAccount = { ...cachedAccount, avatar };
    return avatar;
  },

  listDevices: async () => {
    const res = await authedRequest('/account/devices', 'GET');
    if (!res?.ok) return null;
    return await tryParseJson<AccountDeviceItem[]>(res);
  },

  upsertDevice: async (installId, patch) => {
    const res = await authedRequest(`/account/devices/${encodeURIComponent(installId)}`, 'PUT', { json: patch });
    return toEnvelopeResult<AuthDeviceUpsertResponse>(res);
  },

  setDeviceCase: async (installId, caseId) => {
    const res = await authedRequest(`/account/devices/${encodeURIComponent(installId)}/case`, 'PUT', { json: { caseId } });
    if (!res?.ok) return null;
    return await tryParseJson<AccountDeviceItem>(res);
  },

  deleteDevice: async (installId) => {
    const res = await authedRequest(`/account/devices/${encodeURIComponent(installId)}`, 'DELETE');
    return Boolean(res?.ok);
  },

  forgetAccessToken: () => {
    accessToken = null;
    accessTokenExpiresAt = 0;
  },

  listBuilds: async (expectAccount) => {
    const res = await authedRequest('/account/builds', 'GET', undefined, { expectAccount, timeoutMs: BUILD_TIMEOUT_MS });
    if (isWrongAccount(res)) return 'wrongAccount';
    if (!res?.ok) return null;
    return (await tryParseJson<{ builds: AccountBuild[] }>(res))?.builds ?? null;
  },

  saveBuild: async (id, build, expectAccount) => {
    const res = await authedRequest(`/account/builds/${encodeURIComponent(id)}`, 'PUT', { json: { name: build.name, data: build.data } }, { expectAccount, timeoutMs: BUILD_TIMEOUT_MS });
    if (isWrongAccount(res)) return { status: 'wrongAccount' };
    if (!res) return { status: 'failed' };
    if (res.ok) {
      const saved = await tryParseJson<AccountBuild>(res);
      return saved ? { status: 'ok', build: saved } : { status: 'failed' };
    }
    if (res.status === 409) {
      const body = await tryParseJson<{ code?: string; limit?: number }>(res);
      if (body?.code === 'build_limit') return { status: 'limit', limit: body.limit ?? 0 };
    }
    if (res.status === 413) return { status: 'tooLarge' };
    // The api will not take this build as it is, so sending it again changes nothing; a 5xx or 429 is worth another try.
    return res.status === 400 || res.status === 404 ? { status: 'rejected' } : { status: 'failed' };
  },

  deleteBuild: async (id, expectAccount) => {
    const res = await authedRequest(`/account/builds/${encodeURIComponent(id)}`, 'DELETE', undefined, { expectAccount, timeoutMs: BUILD_TIMEOUT_MS });
    if (isWrongAccount(res)) return 'wrongAccount';
    // A build already gone is as deleted as one just removed.
    return Boolean(res && (res.ok || res.status === 404));
  },

  getSharedBuild: async (id) => {
    try {
      const res = await fetch(`${BASE}/builds/${encodeURIComponent(id)}`);
      if (res.status === 404) return { status: 'notFound' };
      if (!res.ok) return { status: 'failed' };
      const build = await tryParseJson<SharedBuild>(res);
      return build ? { status: 'ok', build } : { status: 'failed' };
    } catch {
      return { status: 'failed' };
    }
  },

  listOwnBenchmarks: async () => {
    const res = await authedRequest('/benchmarks/mine', 'GET');
    if (!res?.ok) return null;
    return (await tryParseJson<{ ids: string[] }>(res))?.ids ?? null;
  },

  deleteBenchmark: async (id) => {
    const res = await authedRequest(`/benchmarks/${encodeURIComponent(id)}`, 'DELETE');
    return Boolean(res?.ok);
  },
};

async function toBillingResult<T>(res: Response | null): Promise<BillingResult<T>> {
  if (!res) return { ok: false, status: 0, code: null };
  const body = await tryParseJson<T>(res);
  if (res.ok && body !== null) return { ok: true, data: body };
  return { ok: false, status: res.status, code: billingErrorCode(body) };
}

const BILLING_SURFACE = 'web';

export const directBillingBackend: BillingBackend = {
  surface: BILLING_SURFACE,

  // The api answers the config per caller, so the session goes along when there is one.
  getConfig: async () => {
    try {
      const res = await authedRequest('/billing/config', 'GET') ?? await fetch(`${BASE}/billing/config`);
      return res.ok ? await tryParseJson<BillingConfig>(res) : null;
    } catch {
      return null;
    }
  },

  getMe: async options => toBillingResult<BillingMe>(await authedRequest('/billing/me', 'GET', undefined, { timeoutMs: options?.timeoutMs })),

  checkout: async (planId, acceptedTermsVersion) =>
    toBillingResult<BillingUrl>(await authedRequest('/billing/checkout', 'POST', { json: { planId, surface: BILLING_SURFACE, acceptedTermsVersion } })),

  checkoutEmbedded: async (planId, acceptedTermsVersion) =>
    toBillingResult<BillingEmbedSession>(await authedRequest('/billing/checkout', 'POST', { json: { planId, surface: BILLING_SURFACE, acceptedTermsVersion, ui: 'embedded' } })),

  cancel: async () => toBillingResult<BillingMe>(await authedRequest('/billing/cancel', 'POST')),

  resume: async () => toBillingResult<BillingMe>(await authedRequest('/billing/resume', 'POST')),

  withdraw: async () => toBillingResult<BillingMe>(await authedRequest('/billing/withdraw', 'POST', { json: { confirm: true } })),

  paymentMethod: async () =>
    toBillingResult<BillingUrl>(await authedRequest('/billing/payment-method', 'POST', { json: { surface: BILLING_SURFACE } })),

  paymentMethodEmbedded: async () =>
    toBillingResult<BillingEmbedSession>(await authedRequest('/billing/payment-method', 'POST', { json: { surface: BILLING_SURFACE, ui: 'embedded' } })),

  // The api this build is configured for is the only place a form is framed from.
  allowsEmbedOrigin: origin => origin === API_ORIGIN,

  listInvoices: async () => {
    const res = await authedRequest('/billing/invoices', 'GET');
    if (!res?.ok) return null;
    return (await tryParseJson<{ invoices: BillingInvoice[] }>(res))?.invoices ?? null;
  },

  openHosted: (url) => window.location.assign(url),

  openDocument: (url) => { window.open(url, '_blank', 'noopener,noreferrer'); },
};
