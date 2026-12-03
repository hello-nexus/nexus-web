import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deletePerfOverlayPreset, fetchPerfOverlay, patchPerfOverlay, renamePerfOverlayPreset, savePerfOverlayPreset,
  type PerfOverlayPatch, type PerfOverlayState,
} from '../../../api/perfOverlay';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { applyPatchLocally } from './perfOverlayMetrics';

export interface PerfOverlayApi {
  state: PerfOverlayState | null;
  /** Applies a patch at once and sends it; the service's answer replaces the local guess. */
  apply: (patch: PerfOverlayPatch) => Promise<void>;
  /** Resolves true when the service accepted the preset write. */
  savePreset: (name: string) => Promise<boolean>;
  renamePreset: (id: string, name: string) => Promise<boolean>;
  deletePreset: (id: string) => Promise<boolean>;
}

/**
 * The overlay's service state: read on mount and on every `prefs` signal (the hotkey and tray flip `enabled`
 * from outside), written with optimistic patches. A read never overwrites an edit still on its way out.
 */
export function usePerfOverlay(serviceOnline: boolean, isWindows: boolean): PerfOverlayApi {
  const [state, setState] = useState<PerfOverlayState | null>(null);
  const writesRef = useRef(0);

  const read = useCallback(async () => {
    if (document.hidden || writesRef.current > 0) return;
    const next = await fetchPerfOverlay().catch(() => null);
    if (next && writesRef.current === 0) setState(next);
  }, []);

  useEffect(() => {
    if (!serviceOnline || !isWindows) return;
    void read();
  }, [serviceOnline, isWindows, read]);

  useTopicCallback('prefs', serviceOnline && isWindows, read);

  const write = useCallback(async (send: () => Promise<PerfOverlayState | null>): Promise<boolean> => {
    writesRef.current += 1;
    let ok = false;
    try {
      const next = await send();
      if (next && next.error !== true) {
        setState(next);
        ok = true;
      }
    } catch {
      // The next read restores the service's value.
    } finally {
      writesRef.current -= 1;
    }
    if (writesRef.current === 0) void read();
    return ok;
  }, [read]);

  const apply = useCallback(async (patch: PerfOverlayPatch) => {
    setState(prev => (prev ? applyPatchLocally(prev, patch) : prev));
    await write(() => patchPerfOverlay(patch));
  }, [write]);

  const savePreset = useCallback((name: string) => write(() => savePerfOverlayPreset(name)), [write]);
  const renamePreset = useCallback((id: string, name: string) => write(() => renamePerfOverlayPreset(id, name)), [write]);
  const deletePreset = useCallback((id: string) => write(() => deletePerfOverlayPreset(id)), [write]);

  return { state, apply, savePreset, renamePreset, deletePreset };
}
