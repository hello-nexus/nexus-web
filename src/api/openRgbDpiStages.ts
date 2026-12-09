import { authFetchWithStatus } from './service';

/** One DPI stage of a mouse whose stages Nexus keeps. */
export interface DpiStage {
  dpi: number;
  /** `#rrggbb`, lowercase. */
  color: string;
}

export interface DpiStagesState {
  deviceId: string;
  /** False when the mouse keeps its own stages or the daemon is not connected: no section. */
  editable: boolean;
  minDpi: number;
  maxDpi: number;
  stepDpi: number;
  maxStages: number;
  /** Zero-based stage the mouse is on, -1 when unknown. */
  currentStage: number;
  /** A user list is stored. */
  custom: boolean;
  stages: DpiStage[];
  /** The Reset target. */
  defaults: DpiStage[];
  /** False when the list is saved but the daemon has not taken it yet; the service re-pushes by itself. */
  applied?: boolean;
}

export type DpiStagesWrite =
  | { ok: true; state: DpiStagesState }
  | { ok: false; status: number; msg: string };

interface Envelope {
  error?: boolean;
  msg?: string;
}

const path = (deviceId: string) => `/devices/openrgb/${encodeURIComponent(deviceId)}/dpi-stages`;

// Raw build defines, so the mock stays out of a production bundle (same guard as diagnostics.ts).
type MockModule = typeof import('./openRgbDpiStagesMock');
const loadMock = (import.meta.env.DEV || __DEV_TOOLS__)
  ? (): Promise<MockModule> => import('./openRgbDpiStagesMock')
  : null;

async function readJson<T>(response: Response | null): Promise<T | null> {
  if (!response) return null;
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** The mouse's stages, or null for any answer but a 200 (the caller then shows no section). */
export async function fetchDpiStages(deviceId: string): Promise<DpiStagesState | null> {
  const { response, status } = await authFetchWithStatus(path(deviceId), { cache: 'no-store' });
  // A dev-tools service build without the route answers 404; the mock stands in so the section can be exercised.
  if (status === 404 && loadMock) return (await loadMock()).mockFetch(deviceId);
  if (status !== 200) return null;
  const body = await readJson<DpiStagesState & Envelope>(response);
  return body && !body.error ? body : null;
}

async function write(deviceId: string, method: 'PUT' | 'POST', suffix: string, body: unknown, mockCall: (m: MockModule) => DpiStagesWrite): Promise<DpiStagesWrite> {
  const { response, status } = await authFetchWithStatus(`${path(deviceId)}${suffix}`, { method, body: body ?? {} });
  if (status === 404 && loadMock) return mockCall(await loadMock());
  const json = await readJson<DpiStagesState & Envelope>(response);
  if (status === 200 && json && !json.error) return { ok: true, state: json };
  return { ok: false, status, msg: json?.msg ?? '' };
}

/** Replaces the whole list. A rejection carries the service's message. */
export const putDpiStages = (deviceId: string, stages: readonly DpiStage[]) =>
  write(deviceId, 'PUT', '', { stages }, m => m.mockPut(deviceId, stages));

/** Deletes the stored list; the defaults apply again. */
export const resetDpiStages = (deviceId: string) =>
  write(deviceId, 'POST', '/reset', undefined, m => m.mockReset(deviceId));
