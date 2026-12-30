import { fetchServiceBlob, postServiceBytesWithStatus } from './service';
import { saveBlobToFile } from '../lib/saveFile';
import { sanitizeFileName } from '../panel/widgets/lighting/page/mappingUtils';

export const PRESET_FILE_EXT = '.nexus-preset';

export type PresetImportErrorCode =
  | 'preset_invalid_file'
  | 'preset_unsupported_version'
  | 'preset_wrong_type'
  | 'preset_device_mismatch'
  | 'preset_cap_reached';

export type PresetImportResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'error'; code: PresetImportErrorCode };

const KNOWN_ERROR_CODES = new Set<string>([
  'preset_invalid_file',
  'preset_unsupported_version',
  'preset_wrong_type',
  'preset_device_mismatch',
  'preset_cap_reached',
]);

/** Maps a service preset-import error code to its localized message key. */
export function presetImportErrorKey(code: PresetImportErrorCode): string {
  switch (code) {
    case 'preset_unsupported_version': return 'presets.transfer.error.unsupportedVersion';
    case 'preset_wrong_type': return 'presets.transfer.error.wrongType';
    case 'preset_device_mismatch': return 'presets.transfer.error.deviceMismatch';
    case 'preset_cap_reached': return 'presets.transfer.error.capReached';
    default: return 'presets.transfer.error.invalidFile';
  }
}

/** Downloads a single preset archive from `path` as `<suggestedName>.nexus-preset`. */
export async function exportPresetFile(path: string, suggestedName: string): Promise<boolean> {
  const blob = await fetchServiceBlob(path);
  if (!blob) return false;
  return saveBlobToFile(blob, `${sanitizeFileName(suggestedName)}${PRESET_FILE_EXT}`);
}

/** Uploads a `.nexus-preset` archive to `path` and returns the typed response or a structured error code.
 *  `liveName` names the preset the service saves the live setup as first, when none is active. */
export async function importPresetFile<T>(path: string, file: File, liveName?: string): Promise<PresetImportResult<T>> {
  const url = liveName ? `${path}?liveName=${encodeURIComponent(liveName)}` : path;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { response, status } = await postServiceBytesWithStatus(url, bytes, 'application/zip');
  if (!response) return { kind: 'error', code: 'preset_invalid_file' };
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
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
