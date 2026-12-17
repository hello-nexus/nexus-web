// A download the rep caused is copied to the rep in `file` messages, since the file lands
// on the customer's disk. A download the customer starts is never sent.

import type { CbMessage } from '../../assist/shared/cobrowseCodec';
import { getInputSource, sessionFetch } from './attribution';

const CHUNK_BYTES = 192 * 1024;
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const BACKOFF_MS = 40;

export interface DownloadWatchDeps {
  send: (msg: CbMessage) => void;
  canSendBulk: () => boolean;
  fetcher?: typeof sessionFetch;
  /** True once the session ended; an in-flight transfer stops and lets go of its blob. */
  aborted?: () => boolean;
}

function fileNameOf(anchor: HTMLAnchorElement): string {
  const named = anchor.getAttribute('download');
  if (named) return named;
  try {
    const last = new URL(anchor.href, location.href).pathname.split('/').pop();
    if (last) return decodeURIComponent(last);
  } catch {
    // Fall through to the generic name.
  }
  return 'download';
}

let nextId = 0;

export async function sendFile(blob: Blob, name: string, deps: DownloadWatchDeps): Promise<void> {
  if (blob.size > MAX_FILE_BYTES) return;
  const id = `f${Date.now().toString(36)}${(nextId++).toString(36)}`;
  const mime = blob.type || 'application/octet-stream';
  if (blob.size === 0) {
    deps.send({ type: 'file', id, name, mime, size: 0, offset: 0, bytes: new Uint8Array(0) });
    return;
  }
  for (let offset = 0; offset < blob.size; offset += CHUNK_BYTES) {
    while (!deps.canSendBulk()) {
      if (deps.aborted?.()) return;
      await new Promise((resolve) => setTimeout(resolve, BACKOFF_MS));
    }
    if (deps.aborted?.()) return;
    const bytes = new Uint8Array(await blob.slice(offset, offset + CHUNK_BYTES).arrayBuffer());
    deps.send({ type: 'file', id, name, mime, size: blob.size, offset, bytes });
  }
}

/** Watches anchor downloads and the save picker while installed; returns the undo. */
export function watchDownloads(deps: DownloadWatchDeps): () => void {
  const fetcher = deps.fetcher ?? sessionFetch;
  let ended = false;
  const transferDeps: DownloadWatchDeps = { ...deps, aborted: () => ended };

  const copyToRep = (anchor: HTMLAnchorElement) => {
    if (getInputSource() !== 'rep' || !anchor.hasAttribute('download') || !anchor.href) return;
    const name = fileNameOf(anchor);
    void Promise.resolve()
      .then(() => fetcher(anchor.href, { credentials: 'same-origin' }))
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => (blob && !ended ? sendFile(blob, name, transferDeps) : undefined))
      .catch(() => undefined);
  };

  // Programmatic anchor.click() on a detached anchor never reaches the window listener.
  const proto = HTMLAnchorElement.prototype;
  const originalClick = proto.click;
  const copied = new WeakSet<Element>();
  proto.click = function patchedClick(this: HTMLAnchorElement) {
    copied.add(this);
    copyToRep(this);
    originalClick.call(this);
  };

  const onClick = (e: Event) => {
    if (!(e.target instanceof Element)) return;
    const anchor = e.target.closest('a[download]');
    if (!(anchor instanceof HTMLAnchorElement)) return;
    if (copied.delete(anchor)) return;
    copyToRep(anchor);
  };
  window.addEventListener('click', onClick, true);

  // The picker is an OS dialog; a rep's save falls back to a plain anchor download.
  const w = window as Window & { showSaveFilePicker?: unknown };
  const originalPicker = w.showSaveFilePicker;
  if (typeof originalPicker === 'function') {
    w.showSaveFilePicker = function patchedPicker(this: unknown, ...args: unknown[]) {
      if (getInputSource() === 'rep') return Promise.reject(new DOMException('Not available during Remote Assist', 'SecurityError'));
      return (originalPicker as (...a: unknown[]) => unknown).apply(this, args);
    };
  }

  return () => {
    ended = true;
    proto.click = originalClick;
    window.removeEventListener('click', onClick, true);
    if (originalPicker !== undefined) w.showSaveFilePicker = originalPicker;
  };
}
