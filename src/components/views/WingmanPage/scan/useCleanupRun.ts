import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCleanupJob, startCleanup, type CleanupAction, type CleanupActionState, type CleanupJob } from '../../../../api/wingmanScan';

const POLL_MS = 1500;
const MAX_BACKOFF_MS = 15_000;
// A job the service stops answering for this long is given up on.
export const LOST_AFTER_MS = 120_000;
const FINISHED: readonly string[] = ['done', 'failed'];

// The job this page session started or adopted, so a tab that is closed and reopened mid-job picks it up again
// even before the service reports it.
let rememberedJobId: string | null = null;
// The job the user closed: a findings read that still names it must not bring it back.
let closedJobId: string | null = null;
export const forgetCleanupJob = () => { rememberedJobId = null; closedJobId = null; };

export const jobFinished = (job: CleanupJob): boolean =>
  job.state === 'done' || (job.actions.length > 0 && job.actions.every(a => FINISHED.includes(a.status)));

export interface CleanupRun {
  job: CleanupJob | null;
  /** A batch is starting or running: no second one may be confirmed. */
  active: boolean;
  starting: boolean;
  startFailed: boolean;
  /** Why the service refused the batch, when it said. */
  startCode?: string;
  /** The service stopped answering for this job. */
  lost: boolean;
  start: (actions: { key: string; action: CleanupAction }[], continueWithoutRestorePoint?: boolean) => void;
  /** Leave a finished or lost job. */
  clear: () => void;
}

/**
 * The one clean-up job of the Scan tab: started here, adopted from the service when one is already running, followed
 * until it is done, and given up on after the service stays silent.
 */
export function useCleanupRun(activeJobId?: string): CleanupRun {
  const [jobId, setJobId] = useState<string | null>(() => rememberedJobId);
  const [job, setJob] = useState<CleanupJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const [startCode, setStartCode] = useState<string | undefined>();
  const [lost, setLost] = useState(false);
  const live = useRef(true);
  const busy = useRef(false);
  const latest = useRef<{ jobId: string | null; job: CleanupJob | null }>({ jobId, job });
  useEffect(() => { latest.current = { jobId, job }; });
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  // The service knows a job this tab did not start (another window, or this tab before it was reopened).
  useEffect(() => {
    if (activeJobId && activeJobId !== closedJobId && !jobId && !busy.current) { rememberedJobId = activeJobId; setJobId(activeJobId); }
  }, [activeJobId, jobId]);

  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let silentSince = 0;
    const tick = async () => {
      const next = await fetchCleanupJob(jobId);
      if (!alive) return;
      if (next) {
        failures = 0;
        silentSince = 0;
        setJob(next);
        if (jobFinished(next)) return;
        timer = setTimeout(() => { void tick(); }, POLL_MS);
        return;
      }
      silentSince = silentSince || Date.now();
      failures += 1;
      if (Date.now() - silentSince >= LOST_AFTER_MS) { setLost(true); return; }
      timer = setTimeout(() => { void tick(); }, Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS));
    };
    void tick();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [jobId]);

  const finished = job !== null && jobFinished(job);
  const active = starting || (jobId !== null && !lost && !finished);

  const start = useCallback((actions: { key: string; action: CleanupAction }[], continueWithoutRestorePoint = false) => {
    if (busy.current) return;
    busy.current = true;
    const previous = latest.current.job;
    setStartFailed(false);
    setStartCode(undefined);
    setStarting(true);
    setLost(false);
    // Shown at once as waiting, so the list does not jump when the first poll answers.
    setJob({ actions: actions.map((a): CleanupActionState => ({ ...a, status: 'queued' })) });
    void startCleanup(actions, continueWithoutRestorePoint).then(({ jobId: id, code }) => {
      busy.current = false;
      if (!live.current) { if (id) rememberedJobId = id; return; }
      setStarting(false);
      if (id) { rememberedJobId = id; closedJobId = id === closedJobId ? null : closedJobId; setJobId(id); }
      // A refused batch leaves what was on screen as it was: a finished job's result, or the selection list.
      else { setJob(previous); setStartFailed(true); setStartCode(code); }
    });
  }, []);

  const clear = useCallback(() => {
    closedJobId = latest.current.jobId ?? closedJobId;
    rememberedJobId = null;
    busy.current = false;
    setJobId(null);
    setJob(null);
    setLost(false);
    setStartFailed(false);
    setStartCode(undefined);
  }, []);

  return { job, active, starting, startFailed, startCode, lost, start, clear };
}
