// Collects `file` message chunks into one download. Chunks must arrive in order, one file at a time.

export const FILE_MAX_BYTES = 64 * 1024 * 1024;
/** A partial file that receives nothing for this long is dropped. */
export const FILE_IDLE_MS = 15_000;
const FILE_NAME_MAX = 120;
/** The dashboard's export types. html (the Frames report) stays out: a hostile PC could fake a sign-in page with it. */
const EXPORTED_TYPE_RE = /\.(?:zip|pdf|png|nexus-deck|nexus-preset|nexusmap|nexusprofile)$/i;

export interface FileChunk {
  id: string;
  name: string;
  size: number;
  offset: number;
  bytes: Uint8Array;
}

export interface CompletedFile {
  name: string;
  blob: Blob;
}

export const isAcceptedFile = (name: string): boolean => EXPORTED_TYPE_RE.test(safeFileName(name));

export function safeFileName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim();
  const type = EXPORTED_TYPE_RE.exec(cleaned)?.[0] ?? '';
  if (cleaned.length > FILE_NAME_MAX) return cleaned.slice(0, FILE_NAME_MAX - type.length) + type;
  return cleaned || 'download';
}

interface Partial {
  name: string;
  size: number;
  received: number;
  parts: Uint8Array[];
  touchedAt: number;
}

export class FileAssembler {
  private current: (Partial & { id: string }) | null = null;

  /** True while chunks of this file are still expected. */
  isOpen(id: string): boolean {
    return this.current?.id === id;
  }

  /** Drops a partial file that has gone quiet. */
  sweep(now = Date.now()): void {
    if (this.current && now - this.current.touchedAt > FILE_IDLE_MS) this.current = null;
  }

  reset(): void {
    this.current = null;
  }

  push(chunk: FileChunk, now = Date.now()): CompletedFile | null {
    this.sweep(now);
    let part = this.current;
    if (!part || part.id !== chunk.id) {
      if (part || chunk.offset !== 0 || chunk.size > FILE_MAX_BYTES) return null;
      if (!isAcceptedFile(chunk.name)) return null;
      part = { id: chunk.id, name: safeFileName(chunk.name), size: chunk.size, received: 0, parts: [], touchedAt: now };
      this.current = part;
    }
    if (chunk.offset !== part.received || part.received + chunk.bytes.length > part.size) {
      this.current = null;
      return null;
    }
    part.parts.push(chunk.bytes);
    part.received += chunk.bytes.length;
    part.touchedAt = now;
    if (part.received < part.size) return null;
    this.current = null;
    return { name: part.name, blob: new Blob(part.parts as BlobPart[], { type: 'application/octet-stream' }) };
  }
}
