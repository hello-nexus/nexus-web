// Holds the customer-origin assets that arrive as asset messages and hands out
// local blob: URLs for them. The rep never fetches from the customer.

import { normalizeUrl } from './replayRewrite';

const ALLOWED_MIME_RE = /^image\/(?:png|jpeg|webp|gif|avif|bmp|svg\+xml|x-icon|vnd\.microsoft\.icon)$/;
export const ASSET_STORE_MAX_BYTES = 64 * 1024 * 1024;

interface Entry {
  blobUrl: string;
  bytes: number;
}

export class AssetStore {
  private readonly byUrl = new Map<string, Entry>();
  private total = 0;

  /** Returns the normalized URL the asset answers, or null when it was refused. */
  add(msg: { mime: string; url?: string; bytes: Uint8Array }): string | null {
    if (!msg.url || !ALLOWED_MIME_RE.test(msg.mime)) return null;
    if (msg.bytes.length === 0 || msg.bytes.length > ASSET_STORE_MAX_BYTES) return null;
    const key = normalizeUrl(msg.url);
    const old = this.byUrl.get(key);
    if (old) {
      URL.revokeObjectURL(old.blobUrl);
      this.total -= old.bytes;
      this.byUrl.delete(key);
    }
    // Map order is recency: evict from the front until the new asset fits.
    for (const [url, entry] of this.byUrl) {
      if (this.total + msg.bytes.length <= ASSET_STORE_MAX_BYTES) break;
      URL.revokeObjectURL(entry.blobUrl);
      this.total -= entry.bytes;
      this.byUrl.delete(url);
    }
    const blobUrl = URL.createObjectURL(new Blob([msg.bytes as Uint8Array<ArrayBuffer>], { type: msg.mime }));
    this.byUrl.set(key, { blobUrl, bytes: msg.bytes.length });
    this.total += msg.bytes.length;
    return key;
  }

  resolve = (normalizedUrl: string): string | null => {
    const entry = this.byUrl.get(normalizedUrl);
    if (!entry) return null;
    // A read makes it the most recently used.
    this.byUrl.delete(normalizedUrl);
    this.byUrl.set(normalizedUrl, entry);
    return entry.blobUrl;
  };

  dispose(): void {
    for (const entry of this.byUrl.values()) URL.revokeObjectURL(entry.blobUrl);
    this.byUrl.clear();
    this.total = 0;
  }
}
