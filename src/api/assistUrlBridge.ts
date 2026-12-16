import { ASSIST_URL_ORIGIN, type AssistTransportLike } from './assistTransport';

const MEDIA_SELECTOR = 'img[src],source[src],video[src],audio[src]';
const STRIPPED_HEADERS = new Set(['authorization', 'cookie', 'host', 'origin', 'referer']);

function pathOf(url: string): string | null {
  return url.startsWith(ASSIST_URL_ORIGIN) ? url.slice(ASSIST_URL_ORIGIN.length) || '/' : null;
}

async function tunnelFetch(transport: AssistTransportLike, input: RequestInfo | URL, init?: RequestInit): Promise<Response | null> {
  const url = input instanceof Request ? input.url : String(input);
  const path = pathOf(url);
  if (path === null) return null;
  const source = input instanceof Request ? input : null;
  const headers: Record<string, string> = {};
  new Headers(init?.headers ?? source?.headers).forEach((value, key) => {
    if (!STRIPPED_HEADERS.has(key.toLowerCase())) headers[key] = value;
  });
  const bodySource = init?.body !== undefined ? new Response(init.body) : source && source.body ? source.clone() : null;
  const body = bodySource ? new Uint8Array(await bodySource.arrayBuffer()) : null;
  return transport.request({
    method: init?.method ?? source?.method ?? 'GET',
    path,
    headers,
    body,
    signal: init?.signal ?? source?.signal ?? undefined,
  });
}

/** Routes direct service URLs (fetch and media elements) through the session; the rep browser never reaches the customer's service itself. */
export function installAssistUrlBridge(transport: AssistTransportLike): () => void {
  const nativeFetch = window.fetch;
  window.fetch = async (input, init) => (await tunnelFetch(transport, input, init)) ?? nativeFetch.call(window, input, init);

  const rewriting = new WeakSet<Element>();
  const rewrite = (el: Element) => {
    const src = el.getAttribute('src');
    if (!src || rewriting.has(el) || pathOf(src) === null) return;
    rewriting.add(el);
    void window.fetch(src).then(async (res) => {
      if (!res.ok) return;
      const objectUrl = URL.createObjectURL(await res.blob());
      if (el.getAttribute('src') === src) el.setAttribute('src', objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }).catch(() => undefined).finally(() => rewriting.delete(el));
  };
  const scan = (root: ParentNode) => root.querySelectorAll(MEDIA_SELECTOR).forEach(rewrite);

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes' && record.target instanceof Element) rewrite(record.target);
      record.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        if (node.matches(MEDIA_SELECTOR)) rewrite(node);
        scan(node);
      });
    }
  });
  observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
  scan(document);

  return () => {
    observer.disconnect();
    window.fetch = nativeFetch;
  };
}
