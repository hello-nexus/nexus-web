import { useCallback, useEffect, useRef, useState } from 'react';
import { setWingmanScanning } from '../../../../lib/wingmanActivity';
import { fetchScanFindings, fetchScanStatus, runScan, type ScanFindingsResult } from '../../../../api/wingmanScan';

export type ScanLoad = { kind: 'loading' } | ScanFindingsResult;

const POLL_MS = 1500;

/** The findings, read when the tab opens and again after every change; never polled on their own. */
export function useScanFindings(enabled: boolean): { load: ScanLoad; refresh: () => Promise<void> } {
  const [load, setLoad] = useState<ScanLoad>({ kind: 'loading' });
  const live = useRef(true);
  // A read that left before a later change finished must not overwrite the newer data when it lands.
  const latest = useRef(0);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const refresh = useCallback(async () => {
    const mine = ++latest.current;
    const next = await fetchScanFindings();
    if (live.current && mine === latest.current) setLoad(next);
  }, []);
  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);
  return { load, refresh };
}

export interface ScanRun {
  running: boolean;
  /** 0 to 1 when the service reports it. */
  progress: number | null;
  startFailed: boolean;
  start: () => void;
}

/** Starts a scan and follows it until the service says it is done, then reads the findings again. */
export function useScanRun(enabled: boolean, onDone: () => Promise<void>): ScanRun {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [startFailed, setStartFailed] = useState(false);
  const doneRef = useRef(onDone);
  // The sidebar reads this; a scan that outlives the tab must clear it, so it also clears on unmount.
  useEffect(() => { setWingmanScanning(running); }, [running]);
  useEffect(() => () => setWingmanScanning(false), []);
  useEffect(() => { doneRef.current = onDone; });

  // A scan already running when the tab opens is followed too.
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetchScanStatus().then(s => { if (live && s?.running) setRunning(true); });
    return () => { live = false; };
  }, [enabled]);

  useEffect(() => {
    if (!running) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const s = await fetchScanStatus();
      if (!live) return;
      if (s?.running) {
        setProgress(s.progress ?? null);
        timer = setTimeout(() => { void tick(); }, POLL_MS);
        return;
      }
      await doneRef.current();
      if (!live) return;
      setRunning(false);
      setProgress(null);
    };
    timer = setTimeout(() => { void tick(); }, POLL_MS);
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [running]);

  const start = useCallback(() => {
    setStartFailed(false);
    setRunning(true);
    setProgress(null);
    void runScan().then(ok => { if (!ok) { setRunning(false); setStartFailed(true); } });
  }, []);

  return { running, progress, startFailed, start };
}
