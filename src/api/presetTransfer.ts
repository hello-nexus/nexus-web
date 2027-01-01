import { fetchServiceBlob, postServiceBytesWithStatus } from './service';
import { saveBlobToFile } from '../lib/saveFile';
import { sanitizeFileName } from '../panel/widgets/lighting/page/mappingUtils';

export const PRESET_FILE_EXT = '.nexus-preset';

export type PresetImportErrorCode =
  | 'preset_invalid_file'
  | 'preset_unsupported_version'
  | 'preset_wrong_type'
  | 'preset_device_mismatch'
  | 'preset_cap_reached'
  | 'deck_action_requires_desktop';

export type PresetImportResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'error'; code: PresetImportErrorCode };

const KNOWN_ERROR_CODES = new Set<string>([
  'preset_invalid_file',
  'preset_unsupported_version',
  'preset_wrong_type',
  'preset_device_mismatch',
  'preset_cap_reached',
  'deck_action_requires_desktop',
]);

/** Maps a service preset-import error code to its localized message key. */
export function presetImportErrorKey(code: PresetImportErrorCode): string {
  switch (code) {
    case 'preset_unsupported_version': return 'presets.transfer.error.unsupportedVersion';
    case 'preset_wrong_type': return 'presets.transfer.error.wrongType';
    case 'preset_device_mismatch': return 'presets.transfer.error.deviceMismatch';
    case 'preset_cap_reached': return 'presets.transfer.error.capReached';
    case 'deck_action_requires_desktop': return 'presets.transfer.error.desktopOnly';
    default: return 'presets.transfer.error.invalidFile';
  }
}

/** Downloads a single preset archive from `path` as `<suggestedName>.nexus-preset`. */
export async function exportPresetFile(path: string, suggestedName: string): Promise<boolean> {
  const blob = await fetchServiceBlob(path);
  if (!blob) return false;
  return saveBlobToFile(blob, `${sanitizeFileName(suggestedName)}${PRESET_FILE_EXT}`);
}

/** What to do with the privileged Deck actions a file holds; absent, the service drops them. */
export type PrivilegedMode = 'keep' | 'drop';
/** An import's `privileged` parameter: `ask` makes the service refuse and list them instead. */
export type PrivilegedSend = PrivilegedMode | 'ask';

export interface PrivilegedRefusal {
  kind: 'privileged';
  /** One per kind of action present: hotkey, hotkeySwitch, text, openFile, openFolder, playAudio, deviceSetting, unlistedApp. */
  kinds: string[];
}

/** The kinds listed by an import the service refused to run unasked, or null for any other answer. */
export function privilegedKinds(status: number, body: unknown): string[] | null {
  const kinds = (body as { privileged?: unknown } | null)?.privileged;
  return status === 403 && Array.isArray(kinds) ? kinds.map(String) : null;
}

/** `path` with the import query parameters that are set. */
export function importUrl(path: string, params: { liveName?: string; privileged?: PrivilegedSend }): string {
  const query = Object.entries(params)
    .filter((e): e is [string, string] => !!e[1])
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return query ? `${path}?${query}` : path;
}

async function uploadPreset(url: string, file: File): Promise<{ status: number; body: unknown } | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { response, status } = await postServiceBytesWithStatus(url, bytes, 'application/zip');
  if (!response) return null;
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status, body };
}

function presetResult<T>(res: { status: number; body: unknown } | null): PresetImportResult<T> {
  if (!res) return { kind: 'error', code: 'preset_invalid_file' };
  const { status, body } = res;
  if (status >= 200 && status < 300 && body !== null) {
    return { kind: 'ok', data: body as T };
  }
  const msg = typeof (body as { msg?: unknown } | null)?.msg === 'string'
    ? (body as { msg: string }).msg
    : '';
  const code: PresetImportErrorCode = KNOWN_ERROR_CODES.has(msg)
    ? (msg as PresetImportErrorCode)
    : 'preset_invalid_file';
  return { kind: 'error', code };
}

/** Uploads a `.nexus-preset` archive to `path` and returns the typed response or a structured error code.
 *  `liveName` names the preset the service saves the live setup as first, when none is active. */
export async function importPresetFile<T>(path: string, file: File, liveName?: string): Promise<PresetImportResult<T>> {
  return presetResult<T>(await uploadPreset(importUrl(path, { liveName }), file));
}

/** importPresetFile for a preset that can carry Deck keys, whose actions may need the user's yes. */
export async function importDeckKeyPresetFile<T>(
  path: string, file: File, liveName?: string, privileged?: PrivilegedSend,
): Promise<PresetImportResult<T> | PrivilegedRefusal> {
  const res = await uploadPreset(importUrl(path, { liveName, privileged }), file);
  const kinds = res && privileged === 'ask' ? privilegedKinds(res.status, res.body) : null;
  return kinds ? { kind: 'privileged', kinds } : presetResult<T>(res);
}
