import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deletePerfOverlayPreset, fetchPerfOverlay, patchPerfOverlay, renamePerfOverlayPreset, savePerfOverlayPreset,
  type PerfOverlayPatch, type PerfOverlayPresetResult, type PerfOverlayState,
} from '../../../api/perfOverlay';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { applyPatchLocally } from './perfOverlayMetrics';

/** What a preset write resolves to; the modal words each failure differently. */
export type PresetOutcome = PerfOverlayPresetResult['kind'];

export interface PerfOverlayApi {
  state: PerfOverlayState | null;
  /** Bumps whenever the service's own answer replaces the state, so anything holding a local draft can drop it. */
  version: number;
  /** Applies a patch at once and sends it; the service's answer replaces the local guess. */
  apply: (patch: PerfOverlayPatch) => Promise<void>;
  savePreset: (name: string) => Promise<PresetOutcome>;
  renamePreset: (id: string, name: string) => Promise<PresetOutcome>;
  deletePreset: (id: string) => Promise<PresetOutcome>;
}

/**
 * The overlay's service state: read on mount and on every `prefs` signal (the hotkey and tray flip `enabled`
 * from outside), written with optimistic patches. Each write builds on the optimistic state its predecessors
 * left, so only the answer to the LAST write issued is applied: an earlier answer arriving late, or after a
 * newer edit, would otherwise wipe that edit. A failed write (or a refused one) falls back to a read.
 */
export function usePerfOverlay(serviceOnline: boolean, isWindows: boolean): PerfOverlayApi {
  const [state, setState] = useState<PerfOverlayState | null>(null);
  const [version, setVersion] = useState(0);
  // Writes in flight, and a ticket counter that orders them.
  const pendingRef = useRef(0);
  const ticketRef = useRef(0);

  const adopt = useCallback((next: PerfOverlayState) => {
    setState(next);
    setVersion(v => v + 1);
  }, []);

  const read = useCallback(async () => {
    if (document.hidden || pendingRef.current > 0) return;
    const ticket = ticketRef.current;
    const next = await fetchPerfOverlay().catch(() => null);
    // A write issued while this read was out is newer than what it saw.
    if (next && pendingRef.current === 0 && ticketRef.current === ticket) adopt(next);
  }, [adopt]);

  useEffect(() => {
    if (!serviceOnline || !isWindows) return;
    void read();
  }, [serviceOnline, isWindows, read]);

  useTopicCallback('prefs', serviceOnline && isWindows, read);

  /** Sends one write and applies its answer if no later write was issued. True when the service accepted it. */
  const write = useCallback(async (send: () => Promise<PerfOverlayState | null>): Promise<boolean> => {
    const ticket = ++ticketRef.current;
    pendingRef.current += 1;
    let ok = false;
    try {
      const next = await send();
      if (next && next.error !== true) {
        ok = true;
        if (ticket === ticketRef.current) adopt(next);
      }
    } catch {
      // Falls through to the read below.
    } finally {
      pendingRef.current -= 1;
    }
    if (!ok && pendingRef.current === 0) void read();
    return ok;
  }, [adopt, read]);

  const apply = useCallback(async (patch: PerfOverlayPatch) => {
    setState(prev => (prev ? applyPatchLocally(prev, patch) : prev));
    await write(() => patchPerfOverlay(patch));
  }, [write]);

  const presetWrite = useCallback(async (send: () => Promise<PerfOverlayPresetResult>): Promise<PresetOutcome> => {
    let kind: PresetOutcome = 'failed';
    await write(async () => {
      const r = await send();
      kind = r.kind;
      return r.kind === 'ok' ? r.state : null;
    });
    return kind;
  }, [write]);

  const savePreset = useCallback((name: string) => presetWrite(() => savePerfOverlayPreset(name)), [presetWrite]);
  const renamePreset = useCallback((id: string, name: string) => presetWrite(() => renamePerfOverlayPreset(id, name)), [presetWrite]);
  const deletePreset = useCallback((id: string) => presetWrite(() => deletePerfOverlayPreset(id)), [presetWrite]);

  return { state, version, apply, savePreset, renamePreset, deletePreset };
}
