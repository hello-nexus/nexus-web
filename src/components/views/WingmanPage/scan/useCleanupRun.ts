import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCleanupJob, startCleanup, type CleanupAction, type CleanupActionState, type CleanupJob } from '../../../../api/wingmanScan';

const POLL_MS = 1500;
const FINISHED: readonly string[] = ['done', 'failed'];

export const jobFinished = (job: CleanupJob): boolean => job.state === 'done' || (job.actions.length > 0 && job.actions.every(a => FINISHED.includes(a.status)));

export interface CleanupRun {
  job: CleanupJob | null;
  starting: boolean;
  startFailed: boolean;
  start: (actions: { key: string; action: CleanupAction }[]) => void;
}

/** Starts one clean-up batch and follows its per-item status until every item is done or failed. */
export function useCleanupRun(): CleanupRun {
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<CleanupJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const next = await fetchCleanupJob(jobId);
      if (!alive) return;
      if (next) setJob(next);
      if (next && jobFinished(next)) return;
      timer = setTimeout(() => { void tick(); }, POLL_MS);
    };
    void tick();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [jobId]);

  const start = useCallback((actions: { key: string; action: CleanupAction }[]) => {
    setStartFailed(false);
    setStarting(true);
    // Shown at once as waiting, so the list does not jump when the first poll answers.
    setJob({ actions: actions.map((a): CleanupActionState => ({ ...a, status: 'queued' })) });
    void startCleanup(actions).then(id => {
      if (!live.current) return;
      setStarting(false);
      if (id) setJobId(id);
      else { setJob(null); setStartFailed(true); }
    });
  }, []);

  return { job, starting, startFailed, start };
}
