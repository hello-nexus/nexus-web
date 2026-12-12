import { useEffect, useState } from 'react';
import { fetchMonitoringEvents } from '../../../api/monitoringEvents';
import { fetchFpsGames, fetchGameReports } from '../../../api/fps';
import { HANDLED_RANGES, isHandledKind, type HandledEvent } from './handled';

const DAY_MS = 86_400_000;
const EVENTS_LIMIT = 10_000;
const LONGEST_DAYS = Math.max(...HANDLED_RANGES);

export interface HandledInputs {
  nowMs: number;
  events: readonly HandledEvent[];
  /** Games Nexus has tracked; 0 when unknown. */
  games: number;
  /** Game reports written; 0 when unknown. */
  reports: number;
}

export const EMPTY_HANDLED_INPUTS: HandledInputs = { nowMs: 0, events: [], games: 0, reports: 0 };

async function load(nowMs: number): Promise<HandledInputs> {
  const [events, games, reports] = await Promise.allSettled([
    fetchMonitoringEvents(nowMs - LONGEST_DAYS * DAY_MS, nowMs, EVENTS_LIMIT, { kinds: 'auto.,thermalGuard' }),
    fetchFpsGames(),
    fetchGameReports(),
  ]);
  const gamesRes = games.status === 'fulfilled' ? games.value : null;
  const reportsRes = reports.status === 'fulfilled' ? reports.value : null;
  return {
    nowMs,
    events: events.status === 'fulfilled'
      ? events.value.filter(e => isHandledKind(e.kind)).map(e => ({ id: e.id, t: e.t, kind: e.kind, detail: e.detail ?? null }))
      : [],
    games: gamesRes?.supported ? gamesRes.games.length : 0,
    reports: Array.isArray(reportsRes?.reports) ? reportsRes.reports.length : 0,
  };
}

/** What Nexus handled on its own, read when the tab opens and again whenever the page becomes visible. */
export function useHandledEvents(enabled: boolean): HandledInputs {
  const [inputs, setInputs] = useState<HandledInputs>(EMPTY_HANDLED_INPUTS);
  const [stamp, setStamp] = useState(() => Date.now());
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') setStamp(Date.now()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void load(stamp).then(r => { if (live) setInputs(r); }).catch(() => undefined);
    return () => { live = false; };
  }, [enabled, stamp]);
  return inputs;
}
