// Collects `file` message chunks into one download. Chunks must arrive in order.

export const FILE_MAX_BYTES = 256 * 1024 * 1024;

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

export function safeFileName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(0, 120);
  return cleaned || 'download';
}

interface Partial {
  name: string;
  size: number;
  received: number;
  parts: Uint8Array[];
}

export class FileAssembler {
  private readonly open = new Map<string, Partial>();

  push(chunk: FileChunk): CompletedFile | null {
    let part = this.open.get(chunk.id);
    if (!part) {
      if (chunk.offset !== 0 || chunk.size > FILE_MAX_BYTES || this.open.size >= 4) return null;
      part = { name: safeFileName(chunk.name), size: chunk.size, received: 0, parts: [] };
      this.open.set(chunk.id, part);
    }
    if (chunk.offset !== part.received || part.received + chunk.bytes.length > part.size) {
      this.open.delete(chunk.id);
      return null;
    }
    part.parts.push(chunk.bytes);
    part.received += chunk.bytes.length;
    if (part.received < part.size) return null;
    this.open.delete(chunk.id);
    return { name: part.name, blob: new Blob(part.parts as BlobPart[], { type: 'application/octet-stream' }) };
  }
}
