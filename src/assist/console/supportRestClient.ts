// Typed REST, Write-Grant, Chunked-Export, and Live-Leg client over the sealed
// Nexus Assist v3 tunnel (Spec Sections 7.1, 7.2).
//
// Loading the versioned assist-mode dashboard bundle is out of scope for Track 2;
// AssistDashboardTransport is the typed interface that bundle will plug into.
// Never imports relayHttp.ts, relayChannel.ts, or relayCrypto.ts.

import {
  bytesToHex,
  MAX_FRAME_PLAINTEXT_BYTES,
  sha256,
  utf8,
  wipeBytes,
} from '../crypto';
import { isCanonicalHex64, isCanonicalUuid, sanitizeDisplayText } from '../shared/encoding';
import { requireNonEmptyString, requireSafeInt } from '../shared/envelope';
import { serializeWriteGrantRequest } from './handshakeWire';

export const MAX_CONCURRENT_VIEW_REQUESTS = 32;
export const MAX_EXPORT_CHUNK_RAW_BYTES = 184_320; // 180 KiB (Spec Section 7.1)
export const MAX_SUPPORT_BUNDLE_BYTES = 64 * 1024 * 1024; // 64 MiB
export const MAX_DIAGNOSTICS_REPORT_BYTES = 16 * 1024 * 1024; // 16 MiB

export type AssistExportKind = 'support_bundle' | 'diagnostics_report';

export interface AssistRestRequest {
  readonly method: string;
  readonly path: string;
  readonly body?: string;
  readonly contentType?: string;
}

export interface AssistRestResponse {
  readonly id: number;
  readonly status: number;
  readonly body: string;
  readonly contentType?: string;
  readonly base64?: boolean;
}

export interface AssistGrantState {
  readonly granted: boolean;
  readonly grantEpoch: number;
  readonly changeChallengeId: string | null;
  readonly lastChangeSeq: number;
  readonly cooldownRetryAfterSec: number | null;
}

export interface AssistExportResult {
  readonly exportId: string;
  readonly kind: AssistExportKind;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly sha256Digest: string;
}

/**
 * Typed interface for the versioned assist-mode dashboard bundle to plug into.
 */
export interface AssistDashboardTransport {
  readonly sessionId: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly webCommit: string;
  readonly bundleIntegrityDigest: string;
  getGrantState(): AssistGrantState;
  requestView(req: AssistRestRequest): Promise<AssistRestResponse>;
  requestChange(req: AssistRestRequest): Promise<AssistRestResponse>;
  requestWriteGrant(reason?: string): Promise<void>;
  downloadExport(kind: AssistExportKind, path: string): Promise<AssistExportResult>;
  sendLiveFrame(plaintext: Uint8Array): Promise<void>;
  onLiveMessage(listener: (plaintext: Uint8Array<ArrayBuffer>) => void): () => void;
  onGrantStateChange(listener: (state: AssistGrantState) => void): () => void;
  endSession(reason?: 'rep_end' | 'console_error'): Promise<void>;
}

export interface SupportRestClientDeps {
  readonly isActiveConnected: () => boolean;
  readonly getLeaseMaxBytes: () => number;
  readonly sendSealedRest: (plaintext: Uint8Array) => Promise<void>;
}

interface PendingHttp {
  readonly kind: 'view' | 'change';
  resolve(res: AssistRestResponse): void;
  reject(err: Error): void;
}

interface ActiveExport {
  readonly requestId: number;
  readonly kind: AssistExportKind;
  readonly path: string;
  exportId: string | null;
  totalBytes: number;
  totalChunks: number;
  expectedSeq: number;
  receivedBytes: number;
  sha256Digest: string;
  chunks: Uint8Array<ArrayBuffer>[];
  resolve(res: AssistExportResult): void;
  reject(err: Error): void;
}

function decodeStandardBase64(b64: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) {
    throw new Error('Invalid base64 encoding in export_chunk');
  }
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function validateRestPath(path: string): void {
  if (!path || !path.startsWith('/') || path.includes('\\')) {
    throw new Error('Invalid REST request path');
  }
  for (let i = 0; i < path.length; i += 1) {
    const code = path.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new Error('REST request path contains control characters');
    }
  }
}

export class SupportRestClient {
  private readonly deps: SupportRestClientDeps;
  private nextRequestId = 1;
  private pending = new Map<number, PendingHttp>();
  private inFlightViews = 0;
  private changeChain: Promise<void> = Promise.resolve();
  private activeExport: ActiveExport | null = null;

  private granted = false;
  private grantEpoch = 0;
  private changeChallengeId: string | null = null;
  private lastChangeSeq = 0;
  private cooldownRetryAfterSec: number | null = null;
  private grantListeners = new Set<(state: AssistGrantState) => void>();

  constructor(deps: SupportRestClientDeps) {
    this.deps = deps;
  }

  getGrantState(): AssistGrantState {
    return {
      granted: this.granted,
      grantEpoch: this.grantEpoch,
      changeChallengeId: this.changeChallengeId,
      lastChangeSeq: this.lastChangeSeq,
      cooldownRetryAfterSec: this.cooldownRetryAfterSec,
    };
  }

  onGrantStateChange(listener: (state: AssistGrantState) => void): () => void {
    this.grantListeners.add(listener);
    return () => {
      this.grantListeners.delete(listener);
    };
  }

  private emitGrantState(): void {
    const snap = this.getGrantState();
    for (const listener of this.grantListeners) {
      try {
        listener(snap);
      } catch {
        // Ignore listener errors.
      }
    }
  }

  applyGrantState(update: {
    granted: boolean;
    grantEpoch: number;
    changeChallengeId?: string | null;
    lastChangeSeq?: number;
  }): void {
    this.granted = update.granted;
    this.grantEpoch = Math.max(this.grantEpoch, update.grantEpoch);
    if (!update.granted) {
      this.changeChallengeId = null;
    } else if (update.changeChallengeId !== undefined) {
      this.changeChallengeId = update.changeChallengeId;
    }
    if (update.lastChangeSeq !== undefined && update.lastChangeSeq > this.lastChangeSeq) {
      this.lastChangeSeq = update.lastChangeSeq;
    }
    if (update.granted) {
      this.cooldownRetryAfterSec = null;
    }
    this.emitGrantState();
  }

  applyChangeChallenge(changeChallengeId: string | null): void {
    if (!this.granted) {
      this.changeChallengeId = null;
      return;
    }
    this.changeChallengeId = changeChallengeId;
    this.emitGrantState();
  }

  applyWriteGrantCooldown(retryAfterSec: number): void {
    this.cooldownRetryAfterSec = retryAfterSec;
    this.emitGrantState();
  }

  /**
   * Invalidates all in-flight REST requests, active chunked exports, and
   * pending change challenges on freeze or teardown (Spec Sections 4, 7.1).
   */
  cancelInFlight(reason: string): void {
    this.changeChallengeId = null;
    const err = new Error(reason);
    const pendingEntries = Array.from(this.pending.values());
    this.pending.clear();
    this.inFlightViews = 0;
    for (const entry of pendingEntries) {
      entry.reject(err);
    }
    if (this.activeExport) {
      this.abortActiveExport(reason);
    }
    this.emitGrantState();
  }

  async requestWriteGrant(reason?: string): Promise<void> {
    if (!this.deps.isActiveConnected()) {
      throw new Error('Cannot request write grant: session is not active');
    }
    const sanitized =
      reason !== undefined ? sanitizeDisplayText(reason, 120) : undefined;
    const payload = serializeWriteGrantRequest(sanitized);
    if (payload.byteLength > MAX_FRAME_PLAINTEXT_BYTES) {
      throw new Error('write_grant_request exceeds frame size cap');
    }
    await this.deps.sendSealedRest(payload);
  }

  async requestView(req: AssistRestRequest): Promise<AssistRestResponse> {
    if (!this.deps.isActiveConnected()) {
      throw new Error('Session is not active');
    }
    validateRestPath(req.path);
    if (this.inFlightViews >= MAX_CONCURRENT_VIEW_REQUESTS) {
      throw new Error(`Max concurrent View requests (${MAX_CONCURRENT_VIEW_REQUESTS}) reached`);
    }

    const id = this.nextRequestId++;
    const wireObj: Record<string, unknown> = {
      id,
      method: (req.method || 'GET').toUpperCase(),
      path: req.path,
    };
    if (req.body !== undefined) wireObj.body = req.body;
    if (req.contentType !== undefined) wireObj.contentType = req.contentType;

    const bytes = utf8(JSON.stringify(wireObj));
    if (bytes.byteLength > MAX_FRAME_PLAINTEXT_BYTES) {
      throw new Error(`REST request exceeds MAX_FRAME_PLAINTEXT_BYTES (${MAX_FRAME_PLAINTEXT_BYTES})`);
    }

    this.inFlightViews += 1;
    return new Promise<AssistRestResponse>((resolve, reject) => {
      this.pending.set(id, { kind: 'view', resolve, reject });
      this.deps.sendSealedRest(bytes).catch((err) => {
        if (this.pending.delete(id)) {
          this.inFlightViews = Math.max(0, this.inFlightViews - 1);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
  }

  /**
   * Executes a Change-class route strictly serialized (concurrency = 1),
   * attaching monotonic change_seq, active grant_epoch, and current
   * change_challenge_id (Spec Section 7.2).
   */
  requestChange(req: AssistRestRequest): Promise<AssistRestResponse> {
    validateRestPath(req.path);
    const run = async (): Promise<AssistRestResponse> => {
      if (!this.deps.isActiveConnected()) {
        throw new Error('Session is not active');
      }
      if (!this.granted || this.grantEpoch <= 0) {
        throw new Error('Write grant is not active');
      }
      if (!this.changeChallengeId) {
        throw new Error('No active change_challenge_id available');
      }

      const id = this.nextRequestId++;
      const changeSeq = this.lastChangeSeq + 1;
      const wireObj: Record<string, unknown> = {
        id,
        method: (req.method || 'POST').toUpperCase(),
        path: req.path,
        change_seq: changeSeq,
        grant_epoch: this.grantEpoch,
        change_challenge_id: this.changeChallengeId,
      };
      if (req.body !== undefined) wireObj.body = req.body;
      if (req.contentType !== undefined) wireObj.contentType = req.contentType;

      const bytes = utf8(JSON.stringify(wireObj));
      if (bytes.byteLength > MAX_FRAME_PLAINTEXT_BYTES) {
        throw new Error(`Change request exceeds MAX_FRAME_PLAINTEXT_BYTES (${MAX_FRAME_PLAINTEXT_BYTES})`);
      }

      this.lastChangeSeq = changeSeq;
      return new Promise<AssistRestResponse>((resolve, reject) => {
        this.pending.set(id, { kind: 'change', resolve, reject });
        this.deps.sendSealedRest(bytes).catch((err) => {
          if (this.pending.delete(id)) {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        });
      });
    };

    const result = this.changeChain.then(run, run);
    this.changeChain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /**
   * Initiates a bounded chunked diagnostics export (support_bundle <= 64 MiB,
   * diagnostics_report <= 16 MiB, one active export at a time, Spec Section 7.1).
   */
  async downloadExport(kind: AssistExportKind, path: string): Promise<AssistExportResult> {
    if (!this.deps.isActiveConnected()) {
      throw new Error('Session is not active');
    }
    validateRestPath(path);
    if (this.activeExport !== null) {
      throw new Error('Another chunked export is already active');
    }

    const id = this.nextRequestId++;
    const wireBytes = utf8(
      JSON.stringify({
        id,
        method: 'GET',
        path,
      }),
    );
    if (wireBytes.byteLength > MAX_FRAME_PLAINTEXT_BYTES) {
      throw new Error('Export request exceeds frame size cap');
    }

    return new Promise<AssistExportResult>((resolve, reject) => {
      this.activeExport = {
        requestId: id,
        kind,
        path,
        exportId: null,
        totalBytes: 0,
        totalChunks: 0,
        expectedSeq: 0,
        receivedBytes: 0,
        sha256Digest: '',
        chunks: [],
        resolve,
        reject,
      };

      // Also track an HTTP error response for this request id (e.g. 403/413/501)
      // so the export rejects cleanly if the service denies it before export_start.
      this.pending.set(id, {
        kind: 'view',
        resolve: (res) => {
          if (res.status >= 400 && this.activeExport && this.activeExport.exportId === null) {
            this.abortActiveExport(`Export rejected by host (HTTP ${res.status}): ${res.body}`);
          }
        },
        reject: (err) => {
          if (this.activeExport) {
            this.abortActiveExport(err.message);
          }
        },
      });
      this.inFlightViews += 1;

      this.deps.sendSealedRest(wireBytes).catch((err) => {
        this.releaseExportRequestSlot(id);
        this.abortActiveExport(err instanceof Error ? err.message : String(err));
      });
    });
  }

  private releaseExportRequestSlot(requestId: number): void {
    if (this.pending.delete(requestId)) {
      this.inFlightViews = Math.max(0, this.inFlightViews - 1);
    }
  }

  handleHttpResponse(obj: Record<string, unknown>): boolean {
    if (typeof obj.id !== 'number' || typeof obj.status !== 'number') {
      return false;
    }
    let id: number;
    let status: number;
    try {
      id = requireSafeInt(obj.id, 'response.id');
      status = requireSafeInt(obj.status, 'response.status');
    } catch {
      return false;
    }
    if (status < 100 || status > 599) {
      return false;
    }
    if (obj.body !== undefined && typeof obj.body !== 'string') {
      return false;
    }
    const body = obj.body ?? '';
    const contentType = typeof obj.contentType === 'string' ? obj.contentType : undefined;
    const base64 = obj.base64 === true ? true : undefined;

    const entry = this.pending.get(id);
    if (!entry) {
      return true;
    }
    this.pending.delete(id);
    if (entry.kind === 'view') {
      this.inFlightViews = Math.max(0, this.inFlightViews - 1);
    }
    if (obj.gzip === true) {
      void gunzipBody(body, contentType).then(
        (r) => entry.resolve({ id, status, body: r.body, contentType, base64: r.base64 }),
        () => entry.resolve({ id, status: 502, body: '', contentType: undefined, base64: undefined }),
      );
      return true;
    }
    entry.resolve({ id, status, body, contentType, base64 });
    return true;
  }

  handleExportStart(obj: Record<string, unknown>): void {
    const active = this.activeExport;
    if (!active) {
      throw new Error('Unexpected export_start with no active export');
    }
    if (active.exportId !== null) {
      this.abortActiveExport('Duplicate export_start received');
      return;
    }

    try {
      const exportId = requireNonEmptyString(obj.export_id, 'export_start.export_id', 64);
      if (!isCanonicalUuid(exportId)) {
        throw new Error('export_start.export_id must be a canonical UUID');
      }
      const kind = requireNonEmptyString(obj.kind, 'export_start.kind', 32);
      if (kind !== 'support_bundle' && kind !== 'diagnostics_report') {
        throw new Error(`Invalid export_start.kind: ${kind}`);
      }
      if (kind !== active.kind) {
        throw new Error(`export_start.kind mismatch (expected ${active.kind}, got ${kind})`);
      }
      const totalBytes = requireSafeInt(obj.total_bytes, 'export_start.total_bytes');
      const totalChunks = requireSafeInt(obj.total_chunks, 'export_start.total_chunks');
      const digest = requireNonEmptyString(obj.sha256_digest, 'export_start.sha256_digest', 64);
      if (!isCanonicalHex64(digest)) {
        throw new Error('export_start.sha256_digest must be 64-char lowercase hex');
      }

      const kindCap =
        kind === 'support_bundle' ? MAX_SUPPORT_BUNDLE_BYTES : MAX_DIAGNOSTICS_REPORT_BYTES;
      const effectiveCap = Math.min(kindCap, this.deps.getLeaseMaxBytes());
      if (totalBytes <= 0 || totalBytes > effectiveCap) {
        throw new Error(
          `export_start.total_bytes (${totalBytes}) out of bounds (1..${effectiveCap})`,
        );
      }
      const minChunks = Math.ceil(totalBytes / MAX_EXPORT_CHUNK_RAW_BYTES);
      if (totalChunks < minChunks || totalChunks > totalBytes) {
        throw new Error(
          `export_start.total_chunks (${totalChunks}) out of bounds (${minChunks}..${totalBytes})`,
        );
      }

      active.exportId = exportId;
      active.totalBytes = totalBytes;
      active.totalChunks = totalChunks;
      active.sha256Digest = digest;
      // Release the pre-export_start HTTP error slot so inFlightViews does not leak (M1).
      this.releaseExportRequestSlot(active.requestId);
    } catch (err) {
      this.abortActiveExport(err instanceof Error ? err.message : 'Invalid export_start');
    }
  }

  async handleExportChunk(obj: Record<string, unknown>, rawFrameBytesLen: number): Promise<void> {
    const active = this.activeExport;
    if (!active || active.exportId === null) {
      throw new Error('Unexpected export_chunk with no started export');
    }

    if (rawFrameBytesLen > MAX_FRAME_PLAINTEXT_BYTES) {
      this.abortActiveExport(
        `export_chunk serialized frame exceeds MAX_FRAME_PLAINTEXT_BYTES (${rawFrameBytesLen})`,
      );
      return;
    }

    try {
      const exportId = requireNonEmptyString(obj.export_id, 'export_chunk.export_id', 64);
      if (exportId !== active.exportId) {
        throw new Error('export_chunk.export_id mismatch');
      }
      const chunkSeq = requireSafeInt(obj.chunk_seq, 'export_chunk.chunk_seq');
      if (chunkSeq !== active.expectedSeq || chunkSeq >= active.totalChunks) {
        throw new Error(
          `Out-of-order export_chunk (expected seq ${active.expectedSeq}, got ${chunkSeq})`,
        );
      }
      const chunkLen = requireSafeInt(obj.chunk_len, 'export_chunk.chunk_len');
      if (chunkLen <= 0 || chunkLen > MAX_EXPORT_CHUNK_RAW_BYTES) {
        throw new Error(
          `export_chunk.chunk_len (${chunkLen}) exceeds cap (${MAX_EXPORT_CHUNK_RAW_BYTES})`,
        );
      }
      const dataB64 = requireNonEmptyString(obj.data, 'export_chunk.data', 250_000);
      const chunkBytes = decodeStandardBase64(dataB64);
      if (chunkBytes.byteLength !== chunkLen) {
        throw new Error(
          `export_chunk decoded length (${chunkBytes.byteLength}) != chunk_len (${chunkLen})`,
        );
      }
      if (active.receivedBytes + chunkLen > active.totalBytes) {
        throw new Error('export_chunk cumulative bytes exceed export_start.total_bytes');
      }

      active.chunks.push(chunkBytes);
      active.receivedBytes += chunkLen;
      active.expectedSeq += 1;

      if (active.expectedSeq === active.totalChunks) {
        if (active.receivedBytes !== active.totalBytes) {
          throw new Error(
            `Export incomplete: received ${active.receivedBytes} of ${active.totalBytes} bytes`,
          );
        }
        const assembled = new Uint8Array(new ArrayBuffer(active.totalBytes));
        let offset = 0;
        for (const c of active.chunks) {
          assembled.set(c, offset);
          offset += c.byteLength;
        }
        const actualDigest = bytesToHex(await sha256(assembled));
        // Re-check active export was not cancelled while awaiting sha256.
        if (this.activeExport !== active) {
          wipeBytes(assembled);
          return;
        }
        if (actualDigest !== active.sha256Digest) {
          wipeBytes(assembled);
          throw new Error('Export SHA-256 digest mismatch');
        }
        const exportIdDone = active.exportId;
        const kindDone = active.kind;
        const digestDone = active.sha256Digest;
        this.activeExport = null;
        active.resolve({
          exportId: exportIdDone,
          kind: kindDone,
          bytes: assembled,
          sha256Digest: digestDone,
        });
      }
    } catch (err) {
      this.abortActiveExport(err instanceof Error ? err.message : 'Invalid export_chunk');
    }
  }

  private abortActiveExport(reason: string): void {
    const active = this.activeExport;
    if (!active) return;
    this.activeExport = null;
    this.releaseExportRequestSlot(active.requestId);
    for (const chunk of active.chunks) {
      wipeBytes(chunk);
    }
    active.chunks = [];
    active.reject(new Error(reason));
  }
}

// The service gzips a read too large for one frame; the body arrives base64.
async function gunzipBody(
  b64: string,
  contentType: string | undefined,
): Promise<{ body: string; base64: true | undefined }> {
  const packed = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  const textual = !contentType || /json|text|javascript|xml|svg/i.test(contentType);
  if (textual) return { body: new TextDecoder().decode(bytes), base64: undefined };
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { body: btoa(bin), base64: true };
}
