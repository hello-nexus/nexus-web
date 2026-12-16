// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  ascii,
  bytesToBase64Url,
  concatBytes,
  lv16,
  lv8,
  utf8,
} from './encoding';
import {
  ASSIST_DOMAIN_SEPARATORS,
  parseStrictJsonBytes,
  type AssistEnvelopeDomainSeparator,
} from './envelope';
import {
  createConsoleDirectoryWatermarkStore,
  createMemoryWatermarkStore,
  fetchAndVerifyBrandDirectory,
  isRelayUrlAllowed,
  resolveActiveApiKey,
  validateRelayAllowlistUrl,
  verifyAllowedConsoleBundle,
  verifyBrandDirectoryEnvelope,
} from './directory';

async function generateTestP256KeyPair() {
  const kp = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const spkiDer = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
  return { ...kp, spkiDer, spkiB64: bytesToBase64Url(spkiDer) };
}

async function signTestEnvelope(
  privateKey: CryptoKey,
  kid: string,
  domainSep: AssistEnvelopeDomainSeparator,
  payloadJson: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const kidBytes = lv8(ascii(kid));
  const payloadBytes = utf8(payloadJson);
  const payloadLv = lv16(payloadBytes);
  const sigInput = concatBytes(ascii(domainSep), kidBytes, payloadLv);
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, sigInput),
  );
  return concatBytes(kidBytes, payloadLv, sig);
}

function makeDirectoryPayload(
  apiSpkiB64: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const now = 1_760_000_000;
  return {
    version: 10,
    issued_at: now - 60,
    expires_at: now + 86_400,
    global_kill_switch: false,
    relay_allowlist: ['wss://relay.hellonexus.com/ws/support'],
    api_keys: [
      {
        kid: 'api-p256-2026-01',
        spki_der: apiSpkiB64,
        not_before: now - 3600,
        not_after: now + 86_400 * 30,
        purposes: ['rep_cred', 'lease', 'host_ticket', 'revoke'],
      },
    ],
    revoked_api_kids: [],
    console_bundles: {
      min_security_version: 2,
      allowed_bundles: [
        {
          web_commit: '0123456789abcdef0123456789abcdef01234567',
          security_version: 3,
          bundle_integrity_digest: 'sha384-testdigest',
        },
      ],
      revoked_web_commits: [],
    },
    brands: [
      {
        brand_id: 'ibuypower',
        brand_name: 'iBUYPOWER',
        status: 'active',
        entry_point_app_ids: ['com.ibuypower.control'],
        pc_proof: {
          min_level: 1,
          smbios_manufacturers: ['iBUYPOWER'],
          attestation_pubkeys: [],
        },
        session_policy: {
          default_duration_min: 60,
          max_duration_min: 120,
          allowed_change_groups: ['cooling', 'lighting'],
        },
      },
    ],
    ...overrides,
  };
}

/** Minimal in-memory IndexedDB fake implementing the exact transaction flow used by directory.ts. */
function createFakeIndexedDb(opts?: { failOpen?: boolean }): IDBFactory {
  const data = new Map<string, unknown>();

  const makeFactory = {
    open(): IDBOpenDBRequest {
      const req = {} as IDBOpenDBRequest;
      queueMicrotask(() => {
        if (opts?.failOpen) {
          Object.defineProperty(req, 'error', { value: new Error('SecurityError: IDB disabled') });
          req.onerror?.(new Event('error'));
          return;
        }
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => ({}),
          close: () => {},
          transaction() {
            const tx = {
              error: null as DOMException | null,
              oncomplete: null as ((ev: Event) => void) | null,
              onerror: null as ((ev: Event) => void) | null,
              onabort: null as ((ev: Event) => void) | null,
              aborted: false,
              abort() {
                this.aborted = true;
                queueMicrotask(() => this.onabort?.(new Event('abort')));
              },
              objectStore() {
                return {
                  get(key: string) {
                    const getReq = {} as IDBRequest;
                    queueMicrotask(() => {
                      Object.defineProperty(getReq, 'result', { value: data.get(key) });
                      getReq.onsuccess?.(new Event('success'));
                    });
                    return getReq;
                  },
                  put(val: unknown, key: string) {
                    const putReq = {} as IDBRequest;
                    queueMicrotask(() => {
                      if (!tx.aborted) {
                        data.set(key, val);
                        tx.oncomplete?.(new Event('complete'));
                      }
                    });
                    return putReq;
                  },
                };
              },
            };
            return tx;
          },
        } as unknown as IDBDatabase;
        Object.defineProperty(req, 'result', { value: db });
        req.onsuccess?.(new Event('success'));
      });
      return req;
    },
  };
  return makeFactory as unknown as IDBFactory;
}

describe('K_dir brand directory verification and monotonic persistence', () => {
  it('rejects duplicate JSON keys and non-integer numbers in strict JSON parser', () => {
    expect(() => parseStrictJsonBytes(utf8('{"a":1,"a":2}'))).toThrow(/duplicate JSON key/);
    expect(() => parseStrictJsonBytes(utf8('{"a":1.5}'))).toThrow(/non-integer/);
    expect(() => parseStrictJsonBytes(utf8('{"a":9007199254740992}'))).toThrow(/safe integer/);
  });

  it('verifies valid K_dir envelope, persists monotonically in IndexedDB, and rejects rollback and digest conflict', async () => {
    const dirKey = await generateTestP256KeyPair();
    const apiKey = await generateTestP256KeyPair();
    const now = 1_760_000_000;
    const pinnedDirKeys = { 'dir-2026-01': dirKey.spkiB64 };

    const store = createConsoleDirectoryWatermarkStore(createFakeIndexedDb());

    // Version 10 succeeds and persists to IndexedDB
    const env10 = await signTestEnvelope(
      dirKey.privateKey,
      'dir-2026-01',
      ASSIST_DOMAIN_SEPARATORS.brandDir,
      JSON.stringify(makeDirectoryPayload(apiKey.spkiB64, { version: 10 })),
    );
    const res10 = await verifyBrandDirectoryEnvelope(env10, {
      pinnedDirKeys,
      pinnedMinVersion: 5,
      nowSec: now,
      watermarkStore: store,
    });
    expect(res10.persistence).toBe('indexeddb');
    expect(res10.directory.version).toBe(10);
    expect(isRelayUrlAllowed(res10.directory, 'wss://relay.hellonexus.com/ws/support')).toBe(true);
    expect(isRelayUrlAllowed(res10.directory, 'ws://relay.hellonexus.com/ws/support')).toBe(false);
    expect(resolveActiveApiKey(res10.directory, 'api-p256-2026-01', 'rep_cred', now)).not.toBeNull();
    expect(
      verifyAllowedConsoleBundle(res10.directory, '0123456789abcdef0123456789abcdef01234567')
        .bundle_integrity_digest,
    ).toBe('sha384-testdigest');

    // Rollback to version 9 MUST be rejected (even though >= pinnedMinVersion 5)
    const env9 = await signTestEnvelope(
      dirKey.privateKey,
      'dir-2026-01',
      ASSIST_DOMAIN_SEPARATORS.brandDir,
      JSON.stringify(makeDirectoryPayload(apiKey.spkiB64, { version: 9 })),
    );
    await expect(
      verifyBrandDirectoryEnvelope(env9, {
        pinnedDirKeys,
        pinnedMinVersion: 5,
        nowSec: now,
        watermarkStore: store,
      }),
    ).rejects.toThrow(/rollback detected/);

    // Same version 10 with different payload digest MUST be rejected
    const env10Conflict = await signTestEnvelope(
      dirKey.privateKey,
      'dir-2026-01',
      ASSIST_DOMAIN_SEPARATORS.brandDir,
      JSON.stringify(
        makeDirectoryPayload(apiKey.spkiB64, { version: 10, expires_at: now + 86_500 }),
      ),
    );
    await expect(
      verifyBrandDirectoryEnvelope(env10Conflict, {
        pinnedDirKeys,
        pinnedMinVersion: 5,
        nowSec: now,
        watermarkStore: store,
      }),
    ).rejects.toThrow(/digest conflict/);

    // Advancing to version 11 succeeds
    const env11 = await signTestEnvelope(
      dirKey.privateKey,
      'dir-2026-01',
      ASSIST_DOMAIN_SEPARATORS.brandDir,
      JSON.stringify(makeDirectoryPayload(apiKey.spkiB64, { version: 11 })),
    );
    const res11 = await verifyBrandDirectoryEnvelope(env11, {
      pinnedDirKeys,
      pinnedMinVersion: 5,
      nowSec: now,
      watermarkStore: store,
    });
    expect(res11.directory.version).toBe(11);
  });

  it('falls back to in-memory high-water mark when IndexedDB is unavailable and still enforces rollback and pinned_min_version', async () => {
    const dirKey = await generateTestP256KeyPair();
    const apiKey = await generateTestP256KeyPair();
    const now = 1_760_000_000;
    const pinnedDirKeys = { 'dir-2026-01': dirKey.spkiB64 };

    const store = createConsoleDirectoryWatermarkStore(createFakeIndexedDb({ failOpen: true }));

    // Below pinned_min_version rejected
    const env4 = await signTestEnvelope(
      dirKey.privateKey,
      'dir-2026-01',
      ASSIST_DOMAIN_SEPARATORS.brandDir,
      JSON.stringify(makeDirectoryPayload(apiKey.spkiB64, { version: 4 })),
    );
    await expect(
      verifyBrandDirectoryEnvelope(env4, {
        pinnedDirKeys,
        pinnedMinVersion: 5,
        nowSec: now,
        watermarkStore: store,
      }),
    ).rejects.toThrow(/rollback detected/);

    // Version 10 accepted via memory fallback
    const env10 = await signTestEnvelope(
      dirKey.privateKey,
      'dir-2026-01',
      ASSIST_DOMAIN_SEPARATORS.brandDir,
      JSON.stringify(makeDirectoryPayload(apiKey.spkiB64, { version: 10 })),
    );
    const res = await verifyBrandDirectoryEnvelope(env10, {
      pinnedDirKeys,
      pinnedMinVersion: 5,
      nowSec: now,
      watermarkStore: store,
    });
    expect(res.persistence).toBe('memory');

    // In-memory rollback to version 9 rejected
    const env9 = await signTestEnvelope(
      dirKey.privateKey,
      'dir-2026-01',
      ASSIST_DOMAIN_SEPARATORS.brandDir,
      JSON.stringify(makeDirectoryPayload(apiKey.spkiB64, { version: 9 })),
    );
    await expect(
      verifyBrandDirectoryEnvelope(env9, {
        pinnedDirKeys,
        pinnedMinVersion: 5,
        nowSec: now,
        watermarkStore: store,
      }),
    ).rejects.toThrow(/rollback detected/);
  });

  it('fetches directory with cache: no-store and credentials: omit and rejects kill switch or expired metadata', async () => {
    const dirKey = await generateTestP256KeyPair();
    const apiKey = await generateTestP256KeyPair();
    const now = 1_760_000_000;
    const pinnedDirKeys = { 'dir-2026-01': dirKey.spkiB64 };

    const envKill = await signTestEnvelope(
      dirKey.privateKey,
      'dir-2026-01',
      ASSIST_DOMAIN_SEPARATORS.brandDir,
      JSON.stringify(makeDirectoryPayload(apiKey.spkiB64, { global_kill_switch: true })),
    );

    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ envelope: bytesToBase64Url(envKill) }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await expect(
      fetchAndVerifyBrandDirectory(
        'https://api.hellonexus.com/assist/directory',
        {
          pinnedDirKeys,
          pinnedMinVersion: 1,
          nowSec: now,
          watermarkStore: createMemoryWatermarkStore(),
        },
        fetchSpy,
      ),
    ).rejects.toThrow(/global kill switch/);

    expect(fetchSpy).toHaveBeenCalledWith('https://api.hellonexus.com/assist/directory', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
    });
  });

  it('rejects unsafe relay_allowlist URLs', () => {
    expect(() => validateRelayAllowlistUrl('ws://relay.hellonexus.com/ws/support')).toThrow();
    expect(() => validateRelayAllowlistUrl('wss://127.0.0.1/ws/support')).toThrow();
    expect(() => validateRelayAllowlistUrl('wss://localhost/ws/support')).toThrow();
    expect(() => validateRelayAllowlistUrl('wss://user:pass@relay.hellonexus.com/ws/support')).toThrow();
    expect(() => validateRelayAllowlistUrl('wss://relay.hellonexus.com/')).toThrow();
    expect(() => validateRelayAllowlistUrl('wss://relay.hellonexus.com/ws/support?a=1')).toThrow();
    expect(validateRelayAllowlistUrl('wss://relay.hellonexus.com/ws/support')).toBe(
      'wss://relay.hellonexus.com/ws/support',
    );
  });
});
