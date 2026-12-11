import { useEffect, useRef, useState } from 'react';
import type { WingmanConfigPatch, WingmanStatus } from '../../../api/wingman';
import { clearWingmanProArrival, clearWingmanProIntent, hasWingmanProArrival } from '../../../lib/wingmanProIntent';
import { premiumProvider } from './premiumProvider';

const RETRY_MS = 2000;
const RETRY_MAX = 5;

interface ProArrivalInput {
  status: WingmanStatus | null;
  /** The account's billing shows Wingman Pro; nothing is switched without it. */
  entitled: boolean;
  enable: () => Promise<boolean>;
  choose: (patch: WingmanConfigPatch) => void | Promise<unknown>;
  refresh: () => Promise<unknown>;
}

/** Back from signing in or subscribing with Wingman Pro chosen: switches it on whichever Wingman screen opens, re-reading the status a few times while the service's billing view catches up. */
export function useWingmanProArrival({ status, entitled, enable, choose, refresh }: ProArrivalInput): void {
  // Read once into state (a pure read) so a StrictMode remount sees the same answer; leaving drops it.
  const [arrived] = useState(hasWingmanProArrival);
  useEffect(() => clearWingmanProArrival, []);
  const premium = status ? premiumProvider(status) : null;
  const ran = useRef(false);
  const live = arrived && entitled && status !== null;
  const premiumId = premium?.id ?? null;
  const modelId = premium?.models[0]?.id;

  useEffect(() => {
    if (!live || premiumId === null || ran.current) return;
    ran.current = true;
    const alreadyPro = status.provider === premiumId;
    clearWingmanProIntent();
    if (alreadyPro) return;
    void enable().then((ok) => { if (ok) return choose({ provider: premiumId, model: modelId }); });
  }, [live, premiumId, modelId]); // eslint-disable-line react-hooks/exhaustive-deps

  const waiting = live && premiumId === null;
  useEffect(() => {
    if (!waiting) return undefined;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      void refresh();
      if (attempts >= RETRY_MAX) window.clearInterval(timer);
    }, RETRY_MS);
    return () => window.clearInterval(timer);
  }, [waiting, refresh]);
}
