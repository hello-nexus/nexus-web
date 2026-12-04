import { authFetchWithStatus, fetchService } from './service';
import type { FirmwareStatusItem } from '../hooks/useFirmwareStatus';

export interface RecoverStartResponse {
  started: boolean;
  error?: boolean;
  msg?: string;
  /** Machine code for a refusal; the UI maps it to a localized instruction and never shows msg. */
  reason?: string;
}

/** Recovery rows only (0 or 1): a device stuck in update mode. */
export async function fetchRecoveryRows(): Promise<FirmwareStatusItem[] | null> {
  const rows = await fetchService<FirmwareStatusItem[]>('/devices/firmware/recovery');
  return Array.isArray(rows) ? rows : null;
}

// A refusal is a non-2xx answer whose body carries the reason code, so it is read
// with the status-aware call. null is a request that never got an answer.
async function postRecover(path: string, deviceType: string, version: string): Promise<RecoverStartResponse | null> {
  const { response } = await authFetchWithStatus(path, { method: 'POST', body: { deviceType, version } });
  if (!response) return null;
  let body: Partial<RecoverStartResponse> | null = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON: only the status is known.
  }
  if (response.ok && body) return { started: false, ...body };
  return { started: false, error: true, msg: body?.msg, reason: body?.reason };
}

export function recoverFirmware(deviceType: string, version: string): Promise<RecoverStartResponse | null> {
  return postRecover('/devices/firmware/recover', deviceType, version);
}

export function recoverFirmwareAgain(deviceType: string, version: string): Promise<RecoverStartResponse | null> {
  return postRecover('/devices/firmware/recover-again', deviceType, version);
}
