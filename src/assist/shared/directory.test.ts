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
  ENVELOPE_MAX_BASE64URL_LEN,
  ENVELOPE_MAX_PAYLOAD_BYTES,
  ENVELOPE_MAX_TOTAL_BYTES,
  parseAndVerifyEnvelope,
  parseStrictJsonBytes,
  type AssistEnvelopeDomainSeparator,
} from './envelope';
import {
  DirectoryWatermarkError,
  MAX_DIRECTORY_FETCH_BYTES,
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

  it('rejects expired, future, >30d lifetime, bad signature, duplicate api_keys kid, invalid session_policy, revoked keys/commits, and propagates DirectoryWatermarkError', async () => {
    const dirKey = await generateTestP256KeyPair();
    const otherKey = await generateTestP256KeyPair();
    const apiKey = await generateTestP256KeyPair();
    const now = 1_760_000_000;
    const pinnedDirKeys = { 'dir-2026-01': dirKey.spkiB64 };

    const verifyWith = async (overrides: Record<string, unknown>, signingKey = dirKey.privateKey) => {
      const env = await signTestEnvelope(
        signingKey,
        'dir-2026-01',
        ASSIST_DOMAIN_SEPARATORS.brandDir,
        JSON.stringify(makeDirectoryPayload(apiKey.spkiB64, overrides)),
      );
      return verifyBrandDirectoryEnvelope(env, {
        pinnedDirKeys,
        pinnedMinVersion: 1,
        nowSec: now,
        watermarkStore: createMemoryWatermarkStore(),
      });
    };

    // Expired metadata
    await expect(verifyWith({ issued_at: now - 1000, expires_at: now - 1 })).rejects.toThrow(/expired/);
    // Future issued_at beyond 30s skew
    await expect(verifyWith({ issued_at: now + 60, expires_at: now + 86_400 })).rejects.toThrow(/future/);
    // Lifetime > 30 days (2,592,000s)
    await expect(verifyWith({ issued_at: now, expires_at: now + 2_592_001 })).rejects.toThrow(/lifetime/);
    // Bad signature
    await expect(verifyWith({}, otherKey.privateKey)).rejects.toThrow(/signature/i);
    // Duplicate api_keys[].kid (L3)
    await expect(
      verifyWith({
        api_keys: [
          {
            kid: 'dup-kid',
            spki_der: apiKey.spkiB64,
            not_before: now - 3600,
            not_after: now + 3600,
            purposes: ['rep_cred'],
          },
          {
            kid: 'dup-kid',
            spki_der: apiKey.spkiB64,
            not_before: now - 3600,
            not_after: now + 3600,
            purposes: ['lease'],
          },
        ],
      }),
    ).rejects.toThrow(/duplicate/);

    // Invalid session_policy bounds
    const baseBrand = (makeDirectoryPayload(apiKey.spkiB64).brands as Array<Record<string, unknown>>)[0];
    await expect(
      verifyWith({
        brands: [{ ...baseBrand, session_policy: { default_duration_min: 0, max_duration_min: 60, allowed_change_groups: [] } }],
      }),
    ).rejects.toThrow(/session_policy/);
    await expect(
      verifyWith({
        brands: [{ ...baseBrand, session_policy: { default_duration_min: 90, max_duration_min: 60, allowed_change_groups: [] } }],
      }),
    ).rejects.toThrow(/session_policy/);
    await expect(
      verifyWith({
        brands: [{ ...baseBrand, session_policy: { default_duration_min: 60, max_duration_min: 121, allowed_change_groups: [] } }],
      }),
    ).rejects.toThrow(/session_policy/);

    // API key resolution: revoked, expired/not-yet-valid, wrong purpose
    const { directory } = await verifyWith({
      api_keys: [
        {
          kid: 'api-revoked',
          spki_der: apiKey.spkiB64,
          not_before: now - 3600,
          not_after: now + 3600,
          purposes: ['rep_cred'],
        },
        {
          kid: 'api-window',
          spki_der: apiKey.spkiB64,
          not_before: now + 100,
          not_after: now + 3600,
          purposes: ['lease'],
        },
      ],
      revoked_api_kids: ['api-revoked'],
      console_bundles: {
        min_security_version: 5,
        allowed_bundles: [
          {
            web_commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            security_version: 4,
            bundle_integrity_digest: 'sha384-low',
          },
          {
            web_commit: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            security_version: 6,
            bundle_integrity_digest: 'sha384-revoked',
          },
        ],
        revoked_web_commits: ['bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'],
      },
    });
    expect(resolveActiveApiKey(directory, 'api-revoked', 'rep_cred', now)).toBeNull();
    expect(resolveActiveApiKey(directory, 'api-window', 'lease', now)).toBeNull();
    expect(resolveActiveApiKey(directory, 'api-window', 'rep_cred', now + 200)).toBeNull();
    expect(resolveActiveApiKey(directory, 'api-window', 'lease', now + 200)).not.toBeNull();

    // Revoked web_commit and below min_security_version
    expect(() =>
      verifyAllowedConsoleBundle(directory, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'),
    ).toThrow(/revoked/);
    expect(() =>
      verifyAllowedConsoleBundle(directory, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
    ).toThrow(/min_security_version/);

    // DirectoryWatermarkError propagates instead of falling back to memory (L3)
    const idbStore = createConsoleDirectoryWatermarkStore(createFakeIndexedDb());
    await idbStore.verifyAndAdvance({ version: 10, payloadDigestHex: 'aa' }, 1);
    await expect(
      idbStore.verifyAndAdvance({ version: 9, payloadDigestHex: 'bb' }, 1),
    ).rejects.toBeInstanceOf(DirectoryWatermarkError);
  });

  it('enforces aligned verifier rules (rows 1 to 11)', async () => {
    const dirKey = await generateTestP256KeyPair();
    const apiKey = await generateTestP256KeyPair();
    const now = 1_760_000_000;
    const pinnedDirKeys = { 'dir-2026-01': dirKey.spkiB64 };

    const spkiStdB64 = Buffer.from(apiKey.spkiDer).toString('base64');
    expect(apiKey.spkiDer.length).toBe(91);
    expect(apiKey.spkiB64.length).toBe(122);
    expect(spkiStdB64.length).toBe(124);
    expect(spkiStdB64.endsWith('==')).toBe(true);

    const verifyWith = async (
      overrides: Record<string, unknown>,
      opts?: { pinnedDirKeys?: Record<string, string>; pinnedMinVersion?: number; dirKid?: string },
    ) => {
      const env = await signTestEnvelope(
        dirKey.privateKey,
        opts?.dirKid ?? 'dir-2026-01',
        ASSIST_DOMAIN_SEPARATORS.brandDir,
        JSON.stringify(makeDirectoryPayload(apiKey.spkiB64, overrides)),
      );
      return verifyBrandDirectoryEnvelope(env, {
        pinnedDirKeys: opts?.pinnedDirKeys ?? pinnedDirKeys,
        pinnedMinVersion: opts?.pinnedMinVersion ?? 1,
        nowSec: now,
        watermarkStore: createMemoryWatermarkStore(),
      });
    };

    // Row 1: 91-byte SPKI as 122-char unpadded canonical base64url accepted; padded standard base64 and non-zero trailing bits rejected.
    await expect(verifyWith({})).resolves.toBeDefined();
    await expect(
      verifyWith({
        api_keys: [
          {
            kid: 'api-p256-2026-01',
            spki_der: spkiStdB64,
            not_before: now - 3600,
            not_after: now + 3600,
            purposes: ['lease'],
          },
        ],
      }),
    ).rejects.toThrow();
    const b64UrlAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const lastIdx = b64UrlAlphabet.indexOf(apiKey.spkiB64[apiKey.spkiB64.length - 1]);
    expect(lastIdx >= 0 && (lastIdx & 0x0f) === 0).toBe(true);
    const nonCanonicalSpki = apiKey.spkiB64.slice(0, -1) + b64UrlAlphabet[lastIdx + 1];
    expect(nonCanonicalSpki.length).toBe(122);
    await expect(
      verifyWith({
        api_keys: [
          {
            kid: 'api-p256-2026-01',
            spki_der: nonCanonicalSpki,
            not_before: now - 3600,
            not_after: now + 3600,
            purposes: ['lease'],
          },
        ],
      }),
    ).rejects.toThrow();

    // Row 2: version == 0 rejected even if pinnedMinVersion is 0.
    await expect(verifyWith({ version: 0 }, { pinnedMinVersion: 0 })).rejects.toThrow(/version/);

    // Row 3: empty relay_allowlist, api_keys, brands rejected.
    await expect(verifyWith({ relay_allowlist: [] })).rejects.toThrow(/relay_allowlist/);
    await expect(verifyWith({ api_keys: [] })).rejects.toThrow(/api_keys/);
    await expect(verifyWith({ brands: [] })).rejects.toThrow(/brands/);

    // Row 4: relay_allowlist >512 chars, root path '/', '%', '\', and dot-segments pre-rejected.
    const url513 = 'wss://relay.hellonexus.com/ws/' + 'a'.repeat(513 - 'wss://relay.hellonexus.com/ws/'.length);
    expect(url513.length).toBe(513);
    for (const badRelay of [
      url513,
      'wss://relay.hellonexus.com/',
      'wss://relay.hellonexus.com/ws%2Fsupport',
      'wss://relay.hellonexus.com/ws\\support',
      'wss://relay.hellonexus.com/ws/./support',
      'wss://relay.hellonexus.com/ws/../support',
    ]) {
      await expect(verifyWith({ relay_allowlist: [badRelay] })).rejects.toThrow();
    }

    // Row 5: api_keys[].not_after == not_before rejected.
    await expect(
      verifyWith({
        api_keys: [
          {
            kid: 'api-p256-2026-01',
            spki_der: apiKey.spkiB64,
            not_before: now - 10,
            not_after: now - 10,
            purposes: ['lease'],
          },
        ],
      }),
    ).rejects.toThrow(/validity window/);

    const baseBrand = (makeDirectoryPayload(apiKey.spkiB64).brands as Array<Record<string, unknown>>)[0];

    // Row 6: brands[].brand_name <= 64.
    await expect(verifyWith({ brands: [{ ...baseBrand, brand_name: 'A'.repeat(64) }] })).resolves.toBeDefined();
    await expect(verifyWith({ brands: [{ ...baseBrand, brand_name: 'A'.repeat(65) }] })).rejects.toThrow();

    // Row 7: 1 <= brands[].pc_proof.min_level <= 4.
    await expect(
      verifyWith({ brands: [{ ...baseBrand, pc_proof: { ...(baseBrand.pc_proof as object), min_level: 4 } }] }),
    ).resolves.toBeDefined();
    await expect(
      verifyWith({ brands: [{ ...baseBrand, pc_proof: { ...(baseBrand.pc_proof as object), min_level: 0 } }] }),
    ).rejects.toThrow();
    await expect(
      verifyWith({ brands: [{ ...baseBrand, pc_proof: { ...(baseBrand.pc_proof as object), min_level: 5 } }] }),
    ).rejects.toThrow();

    // Row 8: brands[].pc_proof.attestation_pubkeys[] items <= 256.
    await expect(
      verifyWith({
        brands: [{ ...baseBrand, pc_proof: { ...(baseBrand.pc_proof as object), attestation_pubkeys: ['k'.repeat(256)] } }],
      }),
    ).resolves.toBeDefined();
    await expect(
      verifyWith({
        brands: [{ ...baseBrand, pc_proof: { ...(baseBrand.pc_proof as object), attestation_pubkeys: ['k'.repeat(257)] } }],
      }),
    ).rejects.toThrow();

    // Row 9: duplicate brand_id, duplicate entry_point_app_ids across brands, duplicate web_commit rejected.
    await expect(
      verifyWith({
        brands: [
          baseBrand,
          { ...baseBrand, entry_point_app_ids: ['com.other.app'] },
        ],
      }),
    ).rejects.toThrow(/duplicate brand_id/);
    await expect(
      verifyWith({
        brands: [
          baseBrand,
          { ...baseBrand, brand_id: 'other-brand', entry_point_app_ids: ['com.ibuypower.control'] },
        ],
      }),
    ).rejects.toThrow(/duplicate entry_point_app_id/);
    await expect(
      verifyWith({
        console_bundles: {
          min_security_version: 1,
          allowed_bundles: [
            {
              web_commit: '0123456789abcdef0123456789abcdef01234567',
              security_version: 1,
              bundle_integrity_digest: 'sha384-a',
            },
            {
              web_commit: '0123456789abcdef0123456789abcdef01234567',
              security_version: 2,
              bundle_integrity_digest: 'sha384-b',
            },
          ],
          revoked_web_commits: [],
        },
      }),
    ).rejects.toThrow(/duplicate allowed_bundles web_commit/);

    // Row 10: directory kids use /^[a-zA-Z0-9._-]{1,64}$/, generic SignedEnvelope uses Spec 3.3 NUL-free ASCII.
    await expect(
      verifyWith({
        api_keys: [
          {
            kid: 'api:bad/kid',
            spki_der: apiKey.spkiB64,
            not_before: now - 3600,
            not_after: now + 3600,
            purposes: ['lease'],
          },
        ],
      }),
    ).rejects.toThrow(/kid/);
    await expect(verifyWith({ revoked_api_kids: ['bad kid!'] })).rejects.toThrow(/kid/);
    await expect(
      verifyWith({}, { pinnedDirKeys: { 'dir:bad/kid': dirKey.spkiB64 }, dirKid: 'dir:bad/kid' }),
    ).rejects.toThrow(/kid/);
    const genericEnv = await signTestEnvelope(
      apiKey.privateKey,
      'env:kid/1!',
      ASSIST_DOMAIN_SEPARATORS.lease,
      JSON.stringify({ ok: true }),
    );
    const verifiedGeneric = await parseAndVerifyEnvelope(
      genericEnv,
      ASSIST_DOMAIN_SEPARATORS.lease,
      () => apiKey.publicKey,
    );
    expect(verifiedGeneric.kid).toBe('env:kid/1!');

    // Row 11: whitespace-only strings rejected where non-empty required.
    await expect(verifyWith({ brands: [{ ...baseBrand, brand_name: '   ' }] })).rejects.toThrow();
    await expect(verifyWith({ brands: [{ ...baseBrand, brand_id: '\t\n' }] })).rejects.toThrow();
  });

  it('rejects oversized envelopes before decode/copy and aborts oversized directory fetch responses', async () => {
    const dirKey = await generateTestP256KeyPair();
    const resolveKey = vi.fn(() => dirKey.publicKey);

    // Oversized string input rejected BEFORE base64url decoding (invalid '!' chars would otherwise throw base64url error).
    await expect(
      parseAndVerifyEnvelope(
        '!'.repeat(ENVELOPE_MAX_BASE64URL_LEN + 1),
        ASSIST_DOMAIN_SEPARATORS.brandDir,
        resolveKey,
      ),
    ).rejects.toThrow(/exceeds max size/i);

    // Oversized binary input rejected BEFORE copying or parsing kid/payload.
    await expect(
      parseAndVerifyEnvelope(
        new Uint8Array(ENVELOPE_MAX_TOTAL_BYTES + 1),
        ASSIST_DOMAIN_SEPARATORS.brandDir,
        resolveKey,
      ),
    ).rejects.toThrow(/exceeds max size/i);
    expect(resolveKey).not.toHaveBeenCalled();

    const baseOpts = {
      pinnedDirKeys: { 'dir-2026-01': dirKey.spkiB64 },
      pinnedMinVersion: 1,
      nowSec: 1_760_000_000,
      watermarkStore: createMemoryWatermarkStore(),
    };

    // Declared Content-Length past cap aborts stream immediately.
    let headerCancelled = false;
    const headerStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024));
      },
      cancel() {
        headerCancelled = true;
      },
    });
    const fetchOversizedHeader = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(headerStream, {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(MAX_DIRECTORY_FETCH_BYTES + 1),
        },
      }),
    );
    await expect(
      fetchAndVerifyBrandDirectory('https://api.hellonexus.com/assist/directory', baseOpts, fetchOversizedHeader),
    ).rejects.toThrow(/size cap/i);
    expect(headerCancelled).toBe(true);

    // Streaming body past cap without Content-Length aborts before reading remaining chunks.
    let pulls = 0;
    let streamCancelled = false;
    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(16 * 1024));
      },
      cancel() {
        streamCancelled = true;
      },
    });
    const fetchOversizedStream = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(oversizedStream, {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      }),
    );
    await expect(
      fetchAndVerifyBrandDirectory('https://api.hellonexus.com/assist/directory', baseOpts, fetchOversizedStream),
    ).rejects.toThrow(/size cap/i);
    expect(streamCancelled).toBe(true);
    expect(pulls).toBeLessThanOrEqual(Math.ceil(MAX_DIRECTORY_FETCH_BYTES / (16 * 1024)) + 1);
  });

  it('accepts a maximum-size JSON-wrapped directory envelope and rejects one byte over MAX_DIRECTORY_FETCH_BYTES', async () => {
    const dirKey = await generateTestP256KeyPair();
    const apiKey = await generateTestP256KeyPair();
    const now = 1_760_000_000;
    const basePayload = makeDirectoryPayload(apiKey.spkiB64, { version: 12 });
    const baseJson = JSON.stringify(basePayload);
    // Pad with legal JSON whitespace inside the payload so the signed payload
    // sits at ENVELOPE_MAX_PAYLOAD_BYTES (65000 bytes), producing a JSON-wrapped
    // base64url envelope larger than the old 70 KiB cap (~86.8 KB).
    const padLen = ENVELOPE_MAX_PAYLOAD_BYTES - new TextEncoder().encode(baseJson).byteLength;
    expect(padLen).toBeGreaterThan(0);
    const maxPayloadJson = baseJson.slice(0, -1) + ' '.repeat(padLen) + '}';
    expect(new TextEncoder().encode(maxPayloadJson).byteLength).toBe(ENVELOPE_MAX_PAYLOAD_BYTES);

    const maxEnvelopeBytes = await signTestEnvelope(
      dirKey.privateKey,
      'dir-2026-01',
      ASSIST_DOMAIN_SEPARATORS.brandDir,
      maxPayloadJson,
    );
    const maxEnvelopeB64 = bytesToBase64Url(maxEnvelopeBytes);
    const validJsonBody = JSON.stringify({ envelope: maxEnvelopeB64 });
    const validBytes = new TextEncoder().encode(validJsonBody);
    expect(validBytes.byteLength).toBeGreaterThan(70 * 1024);
    expect(validBytes.byteLength).toBeLessThanOrEqual(MAX_DIRECTORY_FETCH_BYTES);

    const fetchMaxValid = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(validBytes, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const verified = await fetchAndVerifyBrandDirectory(
      'https://api.hellonexus.com/assist/directory',
      {
        pinnedDirKeys: { 'dir-2026-01': dirKey.spkiB64 },
        pinnedMinVersion: 1,
        nowSec: now,
        watermarkStore: createMemoryWatermarkStore(),
      },
      fetchMaxValid,
    );
    expect(verified.directory.version).toBe(12);

    // One byte over MAX_DIRECTORY_FETCH_BYTES must be refused.
    const oneByteOver = new Uint8Array(MAX_DIRECTORY_FETCH_BYTES + 1);
    oneByteOver.set(validBytes, 0);
    oneByteOver.fill(0x20, validBytes.byteLength);
    const fetchOneOver = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(oneByteOver, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    await expect(
      fetchAndVerifyBrandDirectory(
        'https://api.hellonexus.com/assist/directory',
        {
          pinnedDirKeys: { 'dir-2026-01': dirKey.spkiB64 },
          pinnedMinVersion: 1,
          nowSec: now,
          watermarkStore: createMemoryWatermarkStore(),
        },
        fetchOneOver,
      ),
    ).rejects.toThrow(/size cap/i);
  });
});
