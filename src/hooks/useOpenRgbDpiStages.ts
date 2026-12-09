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
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    const next = await fetchDpiStages(deviceId).catch(() => null);
    if (!mounted.current || mine !== seq.current) return;
    setState(next);
  }, [deviceId]);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);
  useTopicCallback('lighting', enabled, () => { void refresh(); });

  const adopt = useCallback((res: DpiStagesWrite) => {
    if (res.ok && mounted.current) {
      // A write's answer is fresher than any fetch begun before it.
      seq.current++;
      setState(res.state);
    }
    return res;
  }, []);

  const save = useCallback(async (stages: readonly DpiStage[]) => adopt(await putDpiStages(deviceId, stages)), [deviceId, adopt]);
  const reset = useCallback(async () => adopt(await resetDpiStages(deviceId)), [deviceId, adopt]);

  return { state, refresh, save, reset };
}
