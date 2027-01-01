// PC clipboard history endpoints + the WS topic that pushes the full payload on every change.

import { authFetchWithStatus, deleteService, fetchService, fetchServiceBlob, putService } from './service';

export const CLIPBOARD_HISTORY_TOPIC = 'clipboard-history';
export const CLIPBOARD_HISTORY_PATH = '/clipboard/history';
export const CLIPBOARD_HISTORY_PAUSED_PATH = '/clipboard/history/paused';
export const CLIPBOARD_TEXT_PATH = '/clipboard/text';

export type ClipboardItemKind = 'text' | 'image' | 'files';

export interface ClipboardHistoryFile {
  name: string;
  path: string;
  exists: boolean;
}

export interface ClipboardHistoryItem {
  id: string;
  kind: ClipboardItemKind;
  /** ISO 8601 UTC. */
  copiedAt: string;
  /** Leading portion of the text; charCount and truncated describe the full item. */
  text?: string;
  charCount?: number;
  truncated?: boolean;
  image?: { width: number; height: number; tooLarge: boolean };
  files?: ClipboardHistoryFile[];
  available: boolean;
}

export interface ClipboardHistoryPayload {
  supported: boolean;
  paused: boolean;
  items: ClipboardHistoryItem[];
}

export function clipboardItemPath(id: string): string {
  return `${CLIPBOARD_HISTORY_PATH}/${encodeURIComponent(id)}`;
}

export function fetchClipboardHistory(): Promise<ClipboardHistoryPayload | null> {
  return fetchService<ClipboardHistoryPayload>(CLIPBOARD_HISTORY_PATH);
}

export function fetchClipboardThumbnail(id: string): Promise<Blob | null> {
  return fetchServiceBlob(`${clipboardItemPath(id)}/thumbnail`);
}

export type ClipboardCopyResult =
  | { ok: true; payload: ClipboardHistoryPayload }
  | { ok: false; code: string | null };

// A refused copy carries a machine code in { error, msg }; msg is never shown raw.
export async function copyClipboardItem(id: string): Promise<ClipboardCopyResult> {
  const { response } = await authFetchWithStatus(`${clipboardItemPath(id)}/copy`, { method: 'POST', body: {} });
  if (!response) return { ok: false, code: null };
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON: the status alone says it failed.
  }
  if (response.ok) {
    const payload = parseClipboardFrame(body);
    return payload ? { ok: true, payload } : { ok: false, code: null };
  }
  const code = (body as { error?: unknown } | null)?.error;
  return { ok: false, code: typeof code === 'string' ? code : null };
}

export function removeClipboardItem(id: string): Promise<ClipboardHistoryPayload | null> {
  return deleteService<ClipboardHistoryPayload>(clipboardItemPath(id));
}

export function clearClipboardHistory(): Promise<ClipboardHistoryPayload | null> {
  return deleteService<ClipboardHistoryPayload>(CLIPBOARD_HISTORY_PATH);
}

export function setClipboardHistoryPaused(paused: boolean): Promise<ClipboardHistoryPayload | null> {
  return putService<ClipboardHistoryPayload>(CLIPBOARD_HISTORY_PAUSED_PATH, { paused });
}

/** Narrows a pushed topic frame to the payload shape; anything else is ignored. */
export function parseClipboardFrame(data: unknown): ClipboardHistoryPayload | null {
  if (typeof data !== 'object' || data === null) return null;
  const frame = data as Partial<ClipboardHistoryPayload>;
  if (typeof frame.supported !== 'boolean' || !Array.isArray(frame.items)) return null;
  return { supported: frame.supported, paused: frame.paused === true, items: frame.items };
}

/** Sets this PC's clipboard through the service; loopback with the desktop token only, so a phone or LAN page gets false. */
export async function setPcClipboardText(text: string): Promise<boolean> {
  const { response } = await authFetchWithStatus(CLIPBOARD_TEXT_PATH, { method: 'POST', body: { text } });
  return response?.ok === true;
}
