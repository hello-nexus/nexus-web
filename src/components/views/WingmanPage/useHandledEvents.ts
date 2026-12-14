import { useEffect, useState } from 'react';
import { fetchMonitoringEvents } from '../../../api/monitoringEvents';
import { HANDLED_DAYS, isHandledKind, type HandledEvent } from './handled';

const DAY_MS = 86_400_000;
const EVENTS_LIMIT = 10_000;

export interface HandledInputs {
  nowMs: number;
  events: readonly HandledEvent[];
}

export const EMPTY_HANDLED_INPUTS: HandledInputs = { nowMs: 0, events: [] };

async function load(nowMs: number): Promise<HandledInputs> {
  const events = await fetchMonitoringEvents(nowMs - HANDLED_DAYS * DAY_MS, nowMs, EVENTS_LIMIT, { kinds: 'auto.,thermalGuard' }).catch(() => []);
  return {
    nowMs,
    events: events.filter(e => isHandledKind(e.kind)).map(e => ({ id: e.id, t: e.t, kind: e.kind, detail: e.detail ?? null })),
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
