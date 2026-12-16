import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { setWingmanScanning } from '../../../../lib/wingmanActivity';
import { fetchScanStatus, runScan } from '../../../../api/wingmanScan';
import { subscribeReadFailure, getScanLoad, getScanLoadedHidden, refreshScanFindings, subscribeScanFindings, type ScanLoad } from './scanFindingsStore';

export type { ScanLoad };

const POLL_MS = 1500;

/** After a write: always a read that starts now. */
const writeRefresh = () => refreshScanFindings('write');
/** Always a new read, but silent on failure: the data just changed under the page. */
const quietRefresh = () => refreshScanFindings('quiet');
/** Background reads share one that is already under way. */
const reload = () => refreshScanFindings();

/** The shared findings, read when the surface opens and again after every change; never polled on their own. */
export function useScanFindings(enabled: boolean): { load: ScanLoad; refresh: () => Promise<void>; reload: () => Promise<void>; refreshQuiet: () => Promise<void>; loadedHidden: boolean } {
  const load = useSyncExternalStore(subscribeScanFindings, getScanLoad);
  const loadedHidden = useSyncExternalStore(subscribeScanFindings, getScanLoadedHidden);
  useEffect(() => {
    if (enabled) void reload();
  }, [enabled]);
  return { load, refresh: writeRefresh, refreshQuiet: quietRefresh, reload, loadedHidden };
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

/** Runs `onFailed` when a read made after a write failed; the last good findings stay on screen meanwhile. */
export function useReadFailureNotice(onFailed: () => void): void {
  const ref = useRef(onFailed);
  useEffect(() => { ref.current = onFailed; });
  useEffect(() => subscribeReadFailure(() => ref.current()), []);
}
