// Everything the mirrored DOM and its CSS reference by URL on this machine travels in
// the stream as an `asset` message, so the rep's page never fetches from here. The
// recorder's events keep the URLs; the rep maps each URL to its local copy.
// Session tokens that image URLs carry are scrubbed from the events and the URLs sent.

import type { CbMessage } from '../../assist/shared/cobrowseCodec';
import { sessionFetch } from './attribution';

const MAX_ASSET_BYTES = 4 * 1024 * 1024;
const MAX_REMEMBERED = 600;
const FETCH_TIMEOUT_MS = 4000;
const FETCH_PARALLEL = 6;
/** Fonts ship with the rep page; the replayer rewrites their URLs. */
const FONT_EXTENSION = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i;
const TOKEN_PARAM = /([?&]token=)[^&"'\\)\s]*/g;

export function scrubTokens(text: string): string {
  return text.replace(TOKEN_PARAM, '$1');
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Absolute URLs on this origin (and blob: URLs minted by it) found anywhere in serialized events. */
export function findAssetUrls(json: string, origin: string = location.origin): string[] {
  const pattern = new RegExp(`(?:blob:)?${escapeRegex(origin)}/[^"'\\\\)\\s,]*`, 'g');
  const found = new Set<string>();
  for (const match of json.matchAll(pattern)) {
    const url = match[0].replace(/[;]+$/, '');
    if (!FONT_EXTENSION.test(url)) found.add(url);
  }
  return [...found];
}

/** Fast non-cryptographic content id; the hash only has to name a payload inside one session. */
export function hashBytes(bytes: Uint8Array): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 2654435761);
    h2 = Math.imul(h2 ^ bytes[i], 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export interface AssetPipeline {
  /** Sends the assets the events reference that the rep lacks, then returns the events with tokens scrubbed. */
  prepare(events: unknown[]): Promise<unknown[]>;
  reset(): void;
}

export function createAssetPipeline(send: (msg: CbMessage) => void, fetcher: typeof sessionFetch = sessionFetch): AssetPipeline {
  // Keyed by the scrubbed URL: what the rep sees is what it asks for.
  const known = new Set<string>();

  const load = async (url: string): Promise<void> => {
    const shown = scrubTokens(url);
    if (known.has(shown)) return;
    if (known.size >= MAX_REMEMBERED) known.clear();
    known.add(shown);
    try {
      const res = await fetcher(url, { credentials: 'same-origin', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim();
      if (!res.ok || !mime.startsWith('image/')) return;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length === 0 || bytes.length > MAX_ASSET_BYTES) return;
      send({ type: 'asset', hash: hashBytes(bytes), mime, url: shown, bytes });
    } catch {
      known.delete(shown);
    }
  };

  return {
    async prepare(events) {
      const json = JSON.stringify(events);
      const urls = findAssetUrls(json).filter((u) => !known.has(scrubTokens(u)));
      for (let i = 0; i < urls.length; i += FETCH_PARALLEL) await Promise.all(urls.slice(i, i + FETCH_PARALLEL).map(load));
      const clean = scrubTokens(json);
      return clean === json ? events : (JSON.parse(clean) as unknown[]);
    },
    reset() {
      known.clear();
    },
  };
}
