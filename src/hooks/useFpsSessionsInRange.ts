import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchFpsSessionsInRange, type FpsRangeSession } from '../api/fps';

// Trailing debounce for a moving domain, so a pan settles before it fetches.
const DOMAIN_DEBOUNCE_MS = 250;
// The service reports the run in progress as a session ending "now", so only
// a refetch reveals a game started since the last one.
const LIVE_REFRESH_MS = 5000;
// A domain that still sits inside the last fetched (or in-flight) window,
// extended by this much past its end, is served from that fetch. The periodic
// refresh extends the coverage to the current domain end every LIVE_REFRESH_MS,
// so a following chart, whose end advances one live-tail poll per tick
// (LIVE_TAIL_POLL_MS in useMetricHistory), never reaches the slack; only a real
// pan or zoom does.
const COVERAGE_SLACK_MS = 3 * LIVE_REFRESH_MS;

// Asked for per fetch so a long window keeps its older sessions; an older
// service clamps the ask to this lower ceiling.
const SESSION_LIMIT = 5000;
const LEGACY_SESSION_CLAMP = 500;

/** A session from the range query, flagged when it was still running at fetch time. */
export interface FpsOverlaySession extends FpsRangeSession {
  inProgress: boolean;
}

export interface UseFpsSessionsInRangeResult {
  sessions: FpsOverlaySession[];
  /** Set when the reply was cut at the service's limit (newest first): the
   *  sessions are only complete from this instant on, so earlier fps points
   *  cannot be judged against them. Null when the reply is complete. */
  completeFromMs: number | null;
  loading: boolean;
}

/** The instant a limit-cut reply stops being complete, or null for a whole reply. */
export function completeFromOf(sessions: readonly FpsRangeSession[]): number | null {
  if (sessions.length === 0 || (sessions.length !== SESSION_LIMIT && sessions.length !== LEGACY_SESSION_CLAMP)) return null;
  return Math.min(...sessions.map(s => s.startedUtcMs));
}

/** Folds a live-tail reply into the cached list by session id, newest first,
 *  re-flagging which session is still running. */
export function mergeTailSessions(cached: readonly FpsOverlaySession[], tail: readonly FpsRangeSession[], nowMs: number): FpsOverlaySession[] {
  const byId = new Map<string, FpsRangeSession>();
  for (const s of cached) byId.set(s.id, s);
  for (const s of tail) byId.set(s.id, s);
  return [...byId.values()]
    .sort((a, b) => b.startedUtcMs - a.startedUtcMs)
    .map(s => ({ ...s, inProgress: nowMs - s.endedUtcMs <= LIVE_REFRESH_MS }));
}

function sameSessions(a: readonly FpsOverlaySession[], b: readonly FpsOverlaySession[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.id !== y.id || x.startedUtcMs !== y.startedUtcMs || x.endedUtcMs !== y.endedUtcMs
      || x.avgFps !== y.avgFps || x.inProgress !== y.inProgress) return false;
  }
  return true;
}

function withinWindow(window: readonly [number, number] | null, from: number, to: number): boolean {
  return window !== null && from >= window[0] && to <= window[1] + COVERAGE_SLACK_MS;
}

/**
 * FPS sessions overlapping `domain`, for the Monitoring chart's FPS overlay.
 * Fetches when the domain leaves the window the last response covered and
 * every LIVE_REFRESH_MS fetches only the live tail, merges it into the cached
 * list and extends the coverage, so a session that just started or ended shows
 * up without a poll per chart tick. The session still
 * running at fetch time is flagged so the overlay can treat it as open-ended
 * between refreshes.
 */
export function useFpsSessionsInRange(domain: readonly [number, number], enabled: boolean): UseFpsSessionsInRangeResult {
  const [sessions, setSessions] = useState<FpsOverlaySession[]>([]);
  const [completeFromMs, setCompleteFromMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const debounceRef = useRef<number | null>(null);
  const coveredRef = useRef<readonly [number, number] | null>(null);
  const inFlightRef = useRef<readonly [number, number] | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback((from: number, to: number, quiet = false) => {
    const seq = ++seqRef.current;
    inFlightRef.current = [from, to];
    if (!quiet) setLoading(true);
    void (async () => {
      const result = await fetchFpsSessionsInRange(from, to, SESSION_LIMIT);
      if (!mountedRef.current || seq !== seqRef.current) return;
      inFlightRef.current = null;
      if (result !== null) coveredRef.current = [from, to];
      const nowMs = Date.now();
      const next: FpsOverlaySession[] = (result?.sessions ?? []).map(s => ({
        ...s,
        inProgress: nowMs - s.endedUtcMs <= LIVE_REFRESH_MS,
      }));
      setSessions(prev => (sameSessions(prev, next) ? prev : next));
      setCompleteFromMs(completeFromOf(next));
      if (!quiet) setLoading(false);
    })();
  }, []);

  const [from, to] = domain;
  useEffect(() => {
    if (!enabled) {
      seqRef.current++;
      coveredRef.current = null;
      inFlightRef.current = null;
      setSessions([]);
      setCompleteFromMs(null);
      setLoading(false);
      return;
    }
    if (withinWindow(coveredRef.current, from, to) || withinWindow(inFlightRef.current, from, to)) return;
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      load(from, to);
    }, DOMAIN_DEBOUNCE_MS);
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [enabled, from, to, load]);

  const domainRef = useRef<readonly [number, number]>(domain);
  useEffect(() => { domainRef.current = [from, to]; }, [from, to]);

  // The periodic refresh asks only for the live tail and folds it into the
  // cached list, so the big-limit fetch of the whole window runs on a domain
  // change alone. Without a successful first fetch it retries the whole window.
  const refreshTail = useCallback(() => {
    const covered = coveredRef.current;
    const [f, t] = domainRef.current;
    if (covered === null) {
      load(f, t, true);
      return;
    }
    const nowMs = Date.now();
    if (t < nowMs - COVERAGE_SLACK_MS) return;
    const seq = seqRef.current;
    void (async () => {
      const tailFrom = Math.max(covered[0], Math.min(covered[1], nowMs - COVERAGE_SLACK_MS));
      const result = await fetchFpsSessionsInRange(tailFrom, nowMs);
      if (!mountedRef.current || seq !== seqRef.current || result === null || coveredRef.current === null) return;
      coveredRef.current = [coveredRef.current[0], Math.max(coveredRef.current[1], t)];
      setSessions(prev => {
        const next = mergeTailSessions(prev, result.sessions, Date.now());
        return sameSessions(prev, next) ? prev : next;
      });
    })();
  }, [load]);

  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(refreshTail, LIVE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [enabled, refreshTail]);

  return { sessions, completeFromMs, loading };
}
