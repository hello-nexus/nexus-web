// Who caused a request: the customer or the rep whose input this page replays.
// The mark outlives the replayed event (timers, debounces and promises still run
// as the rep) and clears on every trusted press, release, click or key, before any
// handler runs: a trusted event is always the customer's, even after a rep move.
// While a session is watched, same-origin requests carry the actor header so the
// service can refuse a rep's out-of-scope actions; requests the service never sees
// (cloud calls straight from the page) are refused here.

export const ACTOR_HEADER = 'X-Nexus-Assist-Actor';

export type InputSource = 'customer' | 'rep';

let source: InputSource = 'customer';
const unsettledRepSaves = new Set<() => void>();
// The local service fetch has no timeout, so a save it never answers stops counting after this long (ms).
const REP_SAVE_HOLD_MAX_MS = 10_000;
let rawFetch: typeof window.fetch | null = null;

export function getInputSource(): InputSource {
  return source;
}

export function markRepInput(): void {
  source = 'rep';
}

/** Who a save acts for: the rep once the rep took part in any edit it carries, even after the session ends, or while a rep save it may be built on is unsettled. */
export function saveActor(pending: InputSource | null = null): InputSource {
  return pending === 'rep' || source === 'rep' || unsettledRepSaves.size > 0 ? 'rep' : 'customer';
}

/** Tracks a rep save until it and the reload after a refusal settle, the bound passes or the session ends; saves built meanwhile may carry the rep's edit. */
export function holdRepSave(save: Promise<unknown>): void {
  const done = () => {
    clearTimeout(timer);
    unsettledRepSaves.delete(done);
  };
  const timer = setTimeout(done, REP_SAVE_HOLD_MAX_MS);
  unsettledRepSaves.add(done);
  save.then(done, done);
}

/** The actor header a save scheduled by the rep sends itself, since the session's fetch patch may be gone by then. */
export function actorHeaders(actor: InputSource): Record<string, string> | undefined {
  return actor === 'rep' ? { [ACTOR_HEADER]: 'rep' } : undefined;
}

/** The page's own fetch, unmarked and unpatched, for the session's internal reads. */
export function sessionFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return (rawFetch ?? window.fetch.bind(window))(input, init);
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const SENSITIVE_PATH = /\/(auth|oauth|account|accounts|billing|subscription|subscriptions|checkout|portal|login|logout|signin|signout|session|sessions|token|tokens)(\/|$)/i;

/** True for a rep-marked request that leaves the service's sight and could act on the account. */
export function shouldRefuseRepRequest(url: URL, method: string, ownOrigins: ReadonlySet<string>): boolean {
  if (ownOrigins.has(url.origin)) return false;
  if (url.protocol === 'blob:' || url.protocol === 'data:') return false;
  return !READ_METHODS.has(method.toUpperCase()) || SENSITIVE_PATH.test(url.pathname);
}

export interface AttributionOptions {
  /** Origins that reach this machine's service, in addition to the page's own. */
  serviceOrigins?: readonly string[];
  /** Localized text for the 403 body a refused rep request gets. */
  refusalMessage?: () => string;
  /** Test seam: jsdom cannot mint trusted events. */
  isTrusted?: (e: Event) => boolean;
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw, location.href);
  } catch {
    return null;
  }
}

function refusedResponse(msg: string): Response {
  return new Response(JSON.stringify({ error: true, msg }), {
    status: 403,
    headers: { 'Content-Type': 'application/json' },
  });
}

const CUSTOMER_INPUT_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'keydown', 'keyup'] as const;

/** Installs the trusted-input listeners and the fetch, XHR and window.open patches; returns the undo. */
export function startAttribution(options: AttributionOptions = {}): () => void {
  const isTrusted = options.isTrusted ?? ((e: Event) => e.isTrusted);
  const refusalMessage = () => options.refusalMessage?.() ?? '';
  const ownOrigins = new Set<string>([location.origin, ...(options.serviceOrigins ?? [])]);
  source = 'customer';

  const onCustomerInput = (e: Event) => {
    if (isTrusted(e)) source = 'customer';
  };
  for (const type of CUSTOMER_INPUT_EVENTS) window.addEventListener(type, onCustomerInput, true);

  const originalFetch = window.fetch;
  rawFetch = originalFetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (source !== 'rep') return originalFetch.call(window, input, init);
    const request = input instanceof Request ? input : null;
    const url = parseUrl(request ? request.url : String(input));
    const method = init?.method ?? request?.method ?? 'GET';
    if (!url) return originalFetch.call(window, input, init);
    if (shouldRefuseRepRequest(url, method, ownOrigins)) return Promise.resolve(refusedResponse(refusalMessage()));
    if (!ownOrigins.has(url.origin)) return originalFetch.call(window, input, init);
    const headers = new Headers(init?.headers ?? request?.headers);
    headers.set(ACTOR_HEADER, 'rep');
    return originalFetch.call(window, input, { ...init, headers });
  };

  const xhrProto = XMLHttpRequest.prototype;
  const originalOpen = xhrProto.open;
  const originalSend = xhrProto.send;
  const pending = new WeakMap<XMLHttpRequest, { method: string; url: URL | null }>();
  xhrProto.open = function patchedOpen(this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    pending.set(this, { method, url: parseUrl(String(url)) });
    return (originalOpen as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof xhrProto.open;
  xhrProto.send = function patchedSend(this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const info = pending.get(this);
    if (source === 'rep' && info?.url) {
      if (shouldRefuseRepRequest(info.url, info.method, ownOrigins)) {
        // Fail like a network error so the caller's error and loadend handlers run instead of hanging.
        queueMicrotask(() => {
          this.dispatchEvent(new ProgressEvent('error'));
          this.dispatchEvent(new ProgressEvent('loadend'));
        });
        return;
      }
      if (ownOrigins.has(info.url.origin)) this.setRequestHeader(ACTOR_HEADER, 'rep');
    }
    originalSend.call(this, body);
  };

  // A rep must not open anything outside Nexus.
  const originalOpenWindow = window.open;
  window.open = function patchedWindowOpen(this: Window, ...args: Parameters<typeof window.open>) {
    if (source === 'rep') return null;
    return originalOpenWindow.apply(this, args);
  } as typeof window.open;

  return () => {
    for (const type of CUSTOMER_INPUT_EVENTS) window.removeEventListener(type, onCustomerInput, true);
    window.fetch = originalFetch;
    xhrProto.open = originalOpen;
    xhrProto.send = originalSend;
    window.open = originalOpenWindow;
    rawFetch = null;
    source = 'customer';
    for (const done of [...unsettledRepSaves]) done();
  };
}
