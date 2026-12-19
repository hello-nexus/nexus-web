// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetStore, ASSET_STORE_MAX_BYTES } from './assetStore';

describe('AssetStore eviction', () => {
  let revoked: string[];
  let n: number;
  beforeEach(() => {
    revoked = [];
    n = 0;
    vi.stubGlobal('URL', { createObjectURL: () => `blob:${n++}`, revokeObjectURL: (u: string) => revoked.push(u) });
  });
  afterEach(() => vi.unstubAllGlobals());

  const asset = (url: string, bytes: number) => ({ mime: 'image/png', url, bytes: new Uint8Array(bytes) });
  const half = ASSET_STORE_MAX_BYTES / 2;

  it('evicts the least recently used asset instead of refusing the new one', () => {
    const store = new AssetStore();
    expect(store.add(asset('http://x.test/a', half))).not.toBeNull();
    expect(store.add(asset('http://x.test/b', half))).not.toBeNull();
    store.resolve('http://x.test/a');
    expect(store.add(asset('http://x.test/c', half))).not.toBeNull();
    expect(store.resolve('http://x.test/b')).toBeNull();
    expect(store.resolve('http://x.test/a')).not.toBeNull();
    expect(store.resolve('http://x.test/c')).not.toBeNull();
    expect(revoked).toHaveLength(1);
  });

  it('still refuses a single asset larger than the whole store', () => {
    expect(new AssetStore().add(asset('http://x.test/a', ASSET_STORE_MAX_BYTES + 1))).toBeNull();
  });
});
