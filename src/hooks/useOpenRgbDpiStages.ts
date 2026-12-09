import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchDpiStages, putDpiStages, resetDpiStages, type DpiStage, type DpiStagesState, type DpiStagesWrite } from '../api/openRgbDpiStages';
import { useTopicCallback } from './useMultiplexSocket';

/**
 * One mouse's DPI stages, refetched on every lighting signal (the service
 * broadcasts it after a write). `state` is null until the first 200, and for
 * any other answer; the caller shows no section then.
 */
export function useOpenRgbDpiStages(deviceId: string, enabled: boolean) {
  const [state, setState] = useState<DpiStagesState | null>(null);
  const mounted = useRef(true);
  // A slow older fetch must never overwrite a newer answer.
  const seq = useRef(0);
  // Only the newest write's answer may land.
  const writeSeq = useRef(0);
  // Broadcasts refetch only for a mouse whose stages are editable; the others cost a daemon round trip each.
  const editable = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    const next = await fetchDpiStages(deviceId).catch(() => null);
    if (!mounted.current || mine !== seq.current) return;
    editable.current = next?.editable === true;
    setState(next);
  }, [deviceId]);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);
  useTopicCallback('lighting', enabled, () => { if (editable.current) void refresh(); });

  const send = useCallback(async (call: () => Promise<DpiStagesWrite>) => {
    const mine = ++writeSeq.current;
    const res = await call();
    if (res.ok && mounted.current && mine === writeSeq.current) {
      // The newest write's answer is fresher than any fetch begun before it.
      seq.current++;
      editable.current = res.state.editable === true;
      setState(res.state);
    }
    return res;
  }, []);

  const save = useCallback((stages: readonly DpiStage[]) => send(() => putDpiStages(deviceId, stages)), [deviceId, send]);
  const reset = useCallback(() => send(() => resetDpiStages(deviceId)), [deviceId, send]);

  return { state, refresh, save, reset };
}
