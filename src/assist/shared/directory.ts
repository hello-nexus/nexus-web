// K_dir offline-signed Brand Directory verification and synchronized monotonic
// persistence for console.assist.hellonexus.com (Spec Section 6.1).
//
// Uses IndexedDB readwrite transactions to atomically compare and advance
// (version, payloadDigestHex), falling back to an in-memory high-water mark
// + pinned_min_version + expires_at when IndexedDB is unavailable.
// Never uses localStorage.

import {
  base64UrlToBytes,
  isCanonicalHex40,
} from './encoding';
import {
  ASSIST_DOMAIN_SEPARATORS,
  ENVELOPE_MAX_BASE64URL_LEN,
  importCanonicalP256SpkiDer,
  parseAndVerifyEnvelope,
  parseStrictJsonBytes,
  requireBoolean,
  requireNonEmptyString,
  requireNonNegSafeInt,
  requireSafeInt,
} from './envelope';

export type AssistApiKeyPurpose = 'rep_cred' | 'lease' | 'host_ticket' | 'revoke';

export interface BrandDirectoryApiKey {
  kid: string;
  spki_der: string;
  spkiDerBytes: Uint8Array<ArrayBuffer>;
  publicKey: CryptoKey;
  not_before: number;
  not_after: number;
  purposes: AssistApiKeyPurpose[];
}

export interface BrandDirectoryConsoleBundle {
  web_commit: string;
  security_version: number;
  bundle_integrity_digest: string;
}

export interface BrandDirectoryEntry {
  brand_id: string;
  brand_name: string;
  status: 'active' | 'suspended';
  entry_point_app_ids: string[];
  pc_proof: {
    min_level: number;
    smbios_manufacturers: string[];
    attestation_pubkeys: string[];
  };
  session_policy: {
    default_duration_min: number;
    max_duration_min: number;
    allowed_change_groups: string[];
  };
}

export interface VerifiedBrandDirectory {
  version: number;
  issued_at: number;
  expires_at: number;
  global_kill_switch: boolean;
  relay_allowlist: string[];
  api_keys: BrandDirectoryApiKey[];
  revoked_api_kids: string[];
  console_bundles: {
    min_security_version: number;
    allowed_bundles: BrandDirectoryConsoleBundle[];
    revoked_web_commits: string[];
  };
  brands: BrandDirectoryEntry[];
  payloadDigestHex: string;
}

export interface DirectoryWatermark {
  version: number;
  payloadDigestHex: string;
}

export interface DirectoryWatermarkStore {
  /**
   * Atomically compares (candidate.version, candidate.payloadDigestHex) against
   * max(pinnedMinVersion, stored.version) and persists the new watermark if valid.
   * Rejects rollback or same-version digest conflict.
   */
  verifyAndAdvance(
    candidate: DirectoryWatermark,
    pinnedMinVersion: number,
  ): Promise<{ persistence: 'indexeddb' | 'memory'; watermark: DirectoryWatermark }>;
}

const MAX_DIRECTORY_LIFETIME_SEC = 2_592_000; // 30 days
const MAX_CLOCK_FUTURE_SKEW_SEC = 30;
const VALID_PURPOSES = new Set<AssistApiKeyPurpose>([
  'rep_cred',
  'lease',
  'host_ticket',
  'revoke',
]);
const KID_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

const IDB_DB_NAME = 'nexus-assist-console-dir';
const IDB_STORE_NAME = 'directory_watermark';
const IDB_RECORD_KEY = 'k_dir';

function isIpLiteralOrLocalhost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  const bare = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
  const normalized = bare.replace(/\.+$/, '');
  if (!normalized || normalized === 'localhost' || normalized.endsWith('.localhost')) {
    return true;
  }
  if (lower.startsWith('[') || normalized.includes(':')) {
    return true;
  }
  if (IPV4_RE.test(normalized)) {
    return true;
  }
  return false;
}

/**
 * Validates a relay_allowlist URL per Section 6.1:
 * exact wss:// scheme, ASCII printable <= 512 chars, no %, \, @, ?, #, or dot-segments
 * before URL normalization, non-empty hostname (no IP literals, no localhost),
 * explicit non-root path matching the raw path.
 */
export function validateRelayAllowlistUrl(raw: string): string {
  if (typeof raw !== 'string' || raw.trim().length === 0 || raw.length > 512) {
    throw new Error(`invalid relay_allowlist URL: ${raw}`);
  }
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charCodeAt(i);
    if (ch < 0x21 || ch >= 0x7f || ch === 0x5c || ch === 0x25) {
      throw new Error(`relay_allowlist URL contains forbidden characters: ${raw}`);
    }
  }
  if (raw.includes('@') || raw.includes('?') || raw.includes('#')) {
    throw new Error(`relay_allowlist URL must not contain userinfo, query, or fragment: ${raw}`);
  }
  if (!raw.startsWith('wss://')) {
    throw new Error(`relay_allowlist URL must use wss:// scheme: ${raw}`);
  }
  const slashIdx = raw.indexOf('/', 'wss://'.length);
  if (slashIdx === -1) {
    throw new Error(`relay_allowlist URL must include an explicit path: ${raw}`);
  }
  const rawPath = raw.slice(slashIdx);
  for (const seg of rawPath.split('/')) {
    if (seg === '.' || seg === '..') {
      throw new Error(`relay_allowlist URL forbids dot-segments: ${raw}`);
    }
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`invalid relay_allowlist URL: ${raw}`);
  }
  if (url.protocol !== 'wss:') {
    throw new Error(`relay_allowlist URL must use wss:// scheme: ${raw}`);
  }
  if (!url.hostname || isIpLiteralOrLocalhost(url.hostname)) {
    throw new Error(`relay_allowlist URL host not permitted: ${raw}`);
  }
  if (url.username || url.password) {
    throw new Error(`relay_allowlist URL must not contain userinfo: ${raw}`);
  }
  if (!url.pathname || url.pathname === '/' || url.pathname !== rawPath) {
    throw new Error(`relay_allowlist URL must include an explicit canonical non-root path: ${raw}`);
  }
  if (url.search || url.hash) {
    throw new Error(`relay_allowlist URL must not contain query or fragment: ${raw}`);
  }
  const portPart = url.port ? `:${url.port}` : '';
  return `wss://${url.hostname.toLowerCase()}${portPart}${url.pathname}`;
}

export function isRelayUrlAllowed(dir: VerifiedBrandDirectory, relayUrl: string): boolean {
  try {
    const normalized = validateRelayAllowlistUrl(relayUrl);
    return dir.relay_allowlist.includes(normalized);
  } catch {
    return false;
  }
}

export function checkDirectoryFreshness(
  dir: VerifiedBrandDirectory,
  trustedNowSec: number,
): void {
  if (dir.global_kill_switch) {
    throw new Error('Remote Assist is disabled by global kill switch');
  }
  if (dir.issued_at > trustedNowSec + MAX_CLOCK_FUTURE_SKEW_SEC) {
    throw new Error('Brand directory issued_at is in the future');
  }
  if (dir.expires_at <= trustedNowSec) {
    throw new Error('Brand directory has expired');
  }
}

export function resolveActiveApiKey(
  dir: VerifiedBrandDirectory,
  kid: string,
  purpose: AssistApiKeyPurpose,
  trustedNowSec: number,
): CryptoKey | null {
  if (dir.revoked_api_kids.includes(kid)) {
    return null;
  }
  const entry = dir.api_keys.find((k) => k.kid === kid);
  if (!entry) {
    return null;
  }
  if (!entry.purposes.includes(purpose)) {
    return null;
  }
  if (trustedNowSec < entry.not_before || trustedNowSec > entry.not_after) {
    return null;
  }
  return entry.publicKey;
}

export function verifyAllowedConsoleBundle(
  dir: VerifiedBrandDirectory,
  webCommit: string,
): BrandDirectoryConsoleBundle {
  if (!isCanonicalHex40(webCommit)) {
    throw new Error('web_commit must be a 40-character lowercase hex string');
  }
  if (dir.console_bundles.revoked_web_commits.includes(webCommit)) {
    throw new Error(`web_commit ${webCommit} is revoked`);
  }
  const bundle = dir.console_bundles.allowed_bundles.find((b) => b.web_commit === webCommit);
  if (!bundle) {
    throw new Error(`web_commit ${webCommit} is not in allowed_bundles`);
  }
  if (bundle.security_version < dir.console_bundles.min_security_version) {
    throw new Error(
      `web_commit ${webCommit} security_version ${bundle.security_version} is below min_security_version ${dir.console_bundles.min_security_version}`,
    );
  }
  return bundle;
}

export class DirectoryWatermarkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DirectoryWatermarkError';
  }
}

function assertMonotonicAdvance(
  stored: DirectoryWatermark | null,
  candidate: DirectoryWatermark,
  pinnedMinVersion: number,
): DirectoryWatermark {
  const floor = stored ? Math.max(pinnedMinVersion, stored.version) : pinnedMinVersion;
  if (candidate.version < floor) {
    throw new DirectoryWatermarkError(
      `Brand directory rollback detected: version ${candidate.version} < floor ${floor}`,
    );
  }
  if (
    stored &&
    candidate.version === stored.version &&
    candidate.payloadDigestHex !== stored.payloadDigestHex
  ) {
    throw new DirectoryWatermarkError(
      `Brand directory digest conflict for version ${candidate.version}`,
    );
  }
  return candidate;
}

/**
 * In-memory monotonic watermark store (used as fallback when IndexedDB is
 * unavailable in private browsing or storage-restricted tabs).
 */
export function createMemoryWatermarkStore(
  initial: DirectoryWatermark | null = null,
): DirectoryWatermarkStore {
  let current: DirectoryWatermark | null = initial ? { ...initial } : null;
  return {
    async verifyAndAdvance(candidate, pinnedMinVersion) {
      const next = assertMonotonicAdvance(current, candidate, pinnedMinVersion);
      current = { ...next };
      return { persistence: 'memory', watermark: next };
    },
  };
}

function openWatermarkDb(idbFactory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = idbFactory.open(IDB_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

function runIdbMonotonicTx(
  db: IDBDatabase,
  candidate: DirectoryWatermark,
  pinnedMinVersion: number,
): Promise<DirectoryWatermark> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
    const store = tx.objectStore(IDB_STORE_NAME);
    const getReq = store.get(IDB_RECORD_KEY);

    let settled = false;
    const fail = (err: unknown) => {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    getReq.onerror = () => fail(getReq.error ?? new Error('IndexedDB read failed'));
    getReq.onsuccess = () => {
      const raw = getReq.result as Partial<DirectoryWatermark> | undefined;
      const stored: DirectoryWatermark | null =
        raw &&
        typeof raw.version === 'number' &&
        Number.isSafeInteger(raw.version) &&
        typeof raw.payloadDigestHex === 'string'
          ? { version: raw.version, payloadDigestHex: raw.payloadDigestHex }
          : null;

      let next: DirectoryWatermark;
      try {
        next = assertMonotonicAdvance(stored, candidate, pinnedMinVersion);
      } catch (err) {
        try {
          tx.abort();
        } catch {
          // ignore abort error
        }
        fail(err);
        return;
      }

      const putReq = store.put(next, IDB_RECORD_KEY);
      putReq.onerror = () => fail(putReq.error ?? new Error('IndexedDB write failed'));
      tx.oncomplete = () => {
        if (!settled) {
          settled = true;
          resolve(next);
        }
      };
      tx.onerror = () => fail(tx.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () => fail(tx.error ?? new Error('IndexedDB transaction aborted'));
    };
  });
}

/**
 * Transactional IndexedDB monotonic watermark store with automatic fallback
 * to in-memory high-water mark when IndexedDB is unavailable or throws
 * storage/quota errors (never uses localStorage).
 */
export function createConsoleDirectoryWatermarkStore(
  idbFactory: IDBFactory | undefined = typeof indexedDB !== 'undefined' ? indexedDB : undefined,
): DirectoryWatermarkStore {
  const memoryFallback = createMemoryWatermarkStore();

  return {
    async verifyAndAdvance(candidate, pinnedMinVersion) {
      if (!idbFactory) {
        return memoryFallback.verifyAndAdvance(candidate, pinnedMinVersion);
      }
      let db: IDBDatabase | null = null;
      try {
        db = await openWatermarkDb(idbFactory);
        const watermark = await runIdbMonotonicTx(db, candidate, pinnedMinVersion);
        // Keep in-memory mirror synchronized in case storage later becomes unavailable.
        await memoryFallback.verifyAndAdvance(watermark, pinnedMinVersion);
        return { persistence: 'indexeddb', watermark };
      } catch (err) {
        // Security rejections (rollback / digest conflict) MUST propagate, never fall back!
        if (err instanceof DirectoryWatermarkError) {
          throw err;
        }
        return memoryFallback.verifyAndAdvance(candidate, pinnedMinVersion);
      } finally {
        db?.close();
      }
    },
  };
}

export interface VerifyDirectoryOptions {
  /** Map of pinned K_dir kid -> canonical 91-byte P-256 SPKI DER (base64url or bytes). */
  pinnedDirKeys: Readonly<Record<string, string | Uint8Array>>;
  /** Build-time minimum directory version floor (outside nexus-api control). */
  pinnedMinVersion: number;
  /** Current Unix timestamp in seconds (defaults to Math.floor(Date.now() / 1000)). */
  nowSec?: number;
  /** Monotonic watermark store (defaults to IndexedDB + memory fallback). */
  watermarkStore?: DirectoryWatermarkStore;
}

export async function verifyBrandDirectoryEnvelope(
  envelopeInput: Uint8Array | string,
  options: VerifyDirectoryOptions,
): Promise<{
  directory: VerifiedBrandDirectory;
  persistence: 'indexeddb' | 'memory';
}> {
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const store = options.watermarkStore ?? createConsoleDirectoryWatermarkStore();

  for (const dirKid of Object.keys(options.pinnedDirKeys)) {
    if (!KID_RE.test(dirKid)) {
      throw new Error(`invalid K_dir keyring kid: ${dirKid}`);
    }
  }

  const verified = await parseAndVerifyEnvelope(
    envelopeInput,
    ASSIST_DOMAIN_SEPARATORS.brandDir,
    async (kid) => {
      if (!KID_RE.test(kid)) {
        return null;
      }
      const rawKey = options.pinnedDirKeys[kid];
      if (!rawKey) return null;
      const bytes =
        typeof rawKey === 'string' ? base64UrlToBytes(rawKey, `K_dir[${kid}]`) : rawKey;
      const parsed = await importCanonicalP256SpkiDer(bytes);
      return parsed.publicKey;
    },
  );

  const p = verified.payload;
  const version = requireSafeInt(p.version, 'version');
  if (version < 1) {
    throw new Error('field "version" must be >= 1');
  }
  const issuedAt = requireSafeInt(p.issued_at, 'issued_at');
  const expiresAt = requireSafeInt(p.expires_at, 'expires_at');
  const lifetime = expiresAt - issuedAt;
  if (lifetime <= 0 || lifetime > MAX_DIRECTORY_LIFETIME_SEC) {
    throw new Error('Brand directory lifetime out of bounds (1..2592000s)');
  }
  const globalKillSwitch = requireBoolean(p.global_kill_switch, 'global_kill_switch');

  if (!Array.isArray(p.relay_allowlist) || p.relay_allowlist.length === 0) {
    throw new Error('Brand directory relay_allowlist must be a non-empty array');
  }
  const relayAllowlist = p.relay_allowlist.map((entry, idx) =>
    validateRelayAllowlistUrl(requireNonEmptyString(entry, `relay_allowlist[${idx}]`, 512)),
  );

  if (!Array.isArray(p.revoked_api_kids)) {
    throw new Error('Brand directory revoked_api_kids must be an array');
  }
  const revokedApiKids = p.revoked_api_kids.map((k, idx) => {
    const rkid = requireNonEmptyString(k, `revoked_api_kids[${idx}]`, 64);
    if (!KID_RE.test(rkid)) {
      throw new Error(`revoked_api_kids[${idx}] invalid kid: ${rkid}`);
    }
    return rkid;
  });

  if (!Array.isArray(p.api_keys) || p.api_keys.length === 0) {
    throw new Error('Brand directory api_keys must be a non-empty array');
  }
  const apiKeys: BrandDirectoryApiKey[] = [];
  const seenApiKids = new Set<string>();
  for (let i = 0; i < p.api_keys.length; i += 1) {
    const raw = p.api_keys[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`api_keys[${i}] must be an object`);
    }
    const obj = raw as Record<string, unknown>;
    const kid = requireNonEmptyString(obj.kid, `api_keys[${i}].kid`, 64);
    if (!KID_RE.test(kid)) {
      throw new Error(`api_keys[${i}].kid invalid`);
    }
    if (seenApiKids.has(kid)) {
      throw new Error(`api_keys[${i}].kid duplicate: ${kid}`);
    }
    seenApiKids.add(kid);
    const spkiB64 = requireNonEmptyString(obj.spki_der, `api_keys[${i}].spki_der`, 256);
    const spkiBytes = base64UrlToBytes(spkiB64, `api_keys[${i}].spki_der`);
    const parsedKey = await importCanonicalP256SpkiDer(spkiBytes);
    const notBefore = requireSafeInt(obj.not_before, `api_keys[${i}].not_before`);
    const notAfter = requireSafeInt(obj.not_after, `api_keys[${i}].not_after`);
    if (notAfter <= notBefore) {
      throw new Error(`api_keys[${i}] validity window invalid`);
    }
    if (!Array.isArray(obj.purposes) || obj.purposes.length === 0) {
      throw new Error(`api_keys[${i}].purposes must be non-empty`);
    }
    const purposes = obj.purposes.map((purp, j) => {
      const s = requireNonEmptyString(purp, `api_keys[${i}].purposes[${j}]`, 32);
      if (!VALID_PURPOSES.has(s as AssistApiKeyPurpose)) {
        throw new Error(`invalid api key purpose: ${s}`);
      }
      return s as AssistApiKeyPurpose;
    });
    apiKeys.push({
      kid,
      spki_der: spkiB64,
      spkiDerBytes: parsedKey.spkiDer,
      publicKey: parsedKey.publicKey,
      not_before: notBefore,
      not_after: notAfter,
      purposes,
    });
  }

  if (!p.console_bundles || typeof p.console_bundles !== 'object' || Array.isArray(p.console_bundles)) {
    throw new Error('Brand directory console_bundles must be an object');
  }
  const cb = p.console_bundles as Record<string, unknown>;
  const minSecurityVersion = requireNonNegSafeInt(
    cb.min_security_version,
    'console_bundles.min_security_version',
  );
  if (!Array.isArray(cb.allowed_bundles)) {
    throw new Error('console_bundles.allowed_bundles must be an array');
  }
  const seenCommits = new Set<string>();
  const allowedBundles: BrandDirectoryConsoleBundle[] = cb.allowed_bundles.map((b, i) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) {
      throw new Error(`console_bundles.allowed_bundles[${i}] must be an object`);
    }
    const bo = b as Record<string, unknown>;
    const webCommit = requireNonEmptyString(bo.web_commit, `allowed_bundles[${i}].web_commit`, 40);
    if (!isCanonicalHex40(webCommit)) {
      throw new Error(`allowed_bundles[${i}].web_commit must be 40 lowercase hex chars`);
    }
    if (seenCommits.has(webCommit)) {
      throw new Error(`duplicate allowed_bundles web_commit: ${webCommit}`);
    }
    seenCommits.add(webCommit);
    return {
      web_commit: webCommit,
      security_version: requireNonNegSafeInt(
        bo.security_version,
        `allowed_bundles[${i}].security_version`,
      ),
      bundle_integrity_digest: requireNonEmptyString(
        bo.bundle_integrity_digest,
        `allowed_bundles[${i}].bundle_integrity_digest`,
        256,
      ),
    };
  });
  if (!Array.isArray(cb.revoked_web_commits)) {
    throw new Error('console_bundles.revoked_web_commits must be an array');
  }
  const revokedWebCommits = cb.revoked_web_commits.map((c, i) => {
    const s = requireNonEmptyString(c, `revoked_web_commits[${i}]`, 40);
    if (!isCanonicalHex40(s)) {
      throw new Error(`revoked_web_commits[${i}] must be 40 lowercase hex chars`);
    }
    return s;
  });

  if (!Array.isArray(p.brands) || p.brands.length === 0) {
    throw new Error('Brand directory brands must be a non-empty array');
  }
  const seenBrands = new Set<string>();
  const seenAppIds = new Set<string>();
  const brands: BrandDirectoryEntry[] = p.brands.map((b, i) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) {
      throw new Error(`brands[${i}] must be an object`);
    }
    const bo = b as Record<string, unknown>;
    const brandId = requireNonEmptyString(bo.brand_id, `brands[${i}].brand_id`, 64);
    if (seenBrands.has(brandId)) {
      throw new Error(`duplicate brand_id: ${brandId}`);
    }
    seenBrands.add(brandId);
    const brandName = requireNonEmptyString(bo.brand_name, `brands[${i}].brand_name`, 64);
    const status = requireNonEmptyString(bo.status, `brands[${i}].status`, 16);
    if (status !== 'active' && status !== 'suspended') {
      throw new Error(`brands[${i}].status invalid: ${status}`);
    }
    if (!Array.isArray(bo.entry_point_app_ids)) {
      throw new Error(`brands[${i}].entry_point_app_ids must be an array`);
    }
    const entryPointAppIds = bo.entry_point_app_ids.map((id, j) => {
      const appId = requireNonEmptyString(id, `brands[${i}].entry_point_app_ids[${j}]`, 160);
      if (seenAppIds.has(appId)) {
        throw new Error(`duplicate entry_point_app_id across brands: ${appId}`);
      }
      seenAppIds.add(appId);
      return appId;
    });
    if (!bo.pc_proof || typeof bo.pc_proof !== 'object' || Array.isArray(bo.pc_proof)) {
      throw new Error(`brands[${i}].pc_proof must be an object`);
    }
    const pcProofObj = bo.pc_proof as Record<string, unknown>;
    const minLevel = requireSafeInt(pcProofObj.min_level, `brands[${i}].pc_proof.min_level`);
    if (minLevel < 1 || minLevel > 4) {
      throw new Error(`brands[${i}].pc_proof.min_level out of range`);
    }
    if (!Array.isArray(pcProofObj.smbios_manufacturers) || !Array.isArray(pcProofObj.attestation_pubkeys)) {
      throw new Error(`brands[${i}].pc_proof arrays missing`);
    }
    const smbiosManufacturers = pcProofObj.smbios_manufacturers.map((m, j) =>
      requireNonEmptyString(m, `brands[${i}].pc_proof.smbios_manufacturers[${j}]`, 160),
    );
    const attestationPubkeys = pcProofObj.attestation_pubkeys.map((k, j) =>
      requireNonEmptyString(k, `brands[${i}].pc_proof.attestation_pubkeys[${j}]`, 256),
    );

    if (!bo.session_policy || typeof bo.session_policy !== 'object' || Array.isArray(bo.session_policy)) {
      throw new Error(`brands[${i}].session_policy must be an object`);
    }
    const sp = bo.session_policy as Record<string, unknown>;
    const defaultMin = requireSafeInt(sp.default_duration_min, `brands[${i}].session_policy.default_duration_min`);
    const maxMin = requireSafeInt(sp.max_duration_min, `brands[${i}].session_policy.max_duration_min`);
    if (defaultMin < 1 || defaultMin > maxMin || maxMin > 120) {
      throw new Error(
        `brands[${i}].session_policy violates 1 <= default_duration_min <= max_duration_min <= 120`,
      );
    }
    if (!Array.isArray(sp.allowed_change_groups)) {
      throw new Error(`brands[${i}].session_policy.allowed_change_groups must be an array`);
    }
    const allowedChangeGroups = sp.allowed_change_groups.map((g, j) =>
      requireNonEmptyString(g, `brands[${i}].session_policy.allowed_change_groups[${j}]`, 64),
    );

    return {
      brand_id: brandId,
      brand_name: brandName,
      status,
      entry_point_app_ids: entryPointAppIds,
      pc_proof: {
        min_level: minLevel,
        smbios_manufacturers: smbiosManufacturers,
        attestation_pubkeys: attestationPubkeys,
      },
      session_policy: {
        default_duration_min: defaultMin,
        max_duration_min: maxMin,
        allowed_change_groups: allowedChangeGroups,
      },
    };
  });

  const directory: VerifiedBrandDirectory = {
    version,
    issued_at: issuedAt,
    expires_at: expiresAt,
    global_kill_switch: globalKillSwitch,
    relay_allowlist: relayAllowlist,
    api_keys: apiKeys,
    revoked_api_kids: revokedApiKids,
    console_bundles: {
      min_security_version: minSecurityVersion,
      allowed_bundles: allowedBundles,
      revoked_web_commits: revokedWebCommits,
    },
    brands,
    payloadDigestHex: verified.payloadDigestHex,
  };

  // Validate freshness before advancing monotonic watermark.
  checkDirectoryFreshness(directory, nowSec);

  const { persistence } = await store.verifyAndAdvance(
    { version: directory.version, payloadDigestHex: directory.payloadDigestHex },
    options.pinnedMinVersion,
  );

  return { directory, persistence };
}

// Bounded overhead for the JSON wrapper `{"envelope":"<b64url>"}` plus minor
// whitespace/formatting around a maximum-size base64url-encoded envelope.
export const DIRECTORY_JSON_OVERHEAD_BYTES = 256;
export const MAX_DIRECTORY_FETCH_BYTES =
  ENVELOPE_MAX_BASE64URL_LEN + DIRECTORY_JSON_OVERHEAD_BYTES;

async function readResponseBytesWithCap(
  res: Response,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const contentLength = res.headers.get('content-length');
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await res.body?.cancel();
      throw new Error(`Brand directory response exceeds size cap (${maxBytes} bytes)`);
    }
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error(`Brand directory response exceeds size cap (${maxBytes} bytes)`);
    }
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Brand directory response exceeds size cap (${maxBytes} bytes)`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Fetches the K_dir-signed brand directory envelope with cache: 'no-store' and
 * credentials: 'omit', then verifies its signature, freshness, and monotonic
 * watermark. Accepts either raw binary response or JSON `{ envelope: "<b64url>" }`.
 */
export async function fetchAndVerifyBrandDirectory(
  directoryUrl: string,
  options: VerifyDirectoryOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  directory: VerifiedBrandDirectory;
  persistence: 'indexeddb' | 'memory';
}> {
  const res = await fetchImpl(directoryUrl, {
    method: 'GET',
    cache: 'no-store',
    credentials: 'omit',
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch brand directory (HTTP ${res.status})`);
  }
  const rawBytes = await readResponseBytesWithCap(res, MAX_DIRECTORY_FETCH_BYTES);
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('application/json')) {
    const json = parseStrictJsonBytes(rawBytes) as { envelope?: unknown };
    if (
      !json ||
      typeof json !== 'object' ||
      Array.isArray(json) ||
      typeof json.envelope !== 'string' ||
      !json.envelope
    ) {
      throw new Error('Brand directory JSON response missing envelope');
    }
    return verifyBrandDirectoryEnvelope(json.envelope, options);
  }
  return verifyBrandDirectoryEnvelope(rawBytes, options);
}
