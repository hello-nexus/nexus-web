import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { WingmanConfigPatch, WingmanStatus } from '../../../api/wingman';
import {
  clearWingmanProArrival, clearWingmanProIntent, getWingmanProArrivalAt, subscribeWingmanProArrival, wingmanProArrivalFresh,
} from '../../../lib/wingmanProIntent';
import { premiumProvider } from './premiumProvider';

const RETRY_MS = 2000;
const RETRY_MAX = 5;

interface ProArrivalInput {
  status: WingmanStatus | null;
  /** The account's billing shows Wingman Pro; nothing is switched without it. */
  entitled: boolean;
  /** An ask or a Local setup or download is under way; the switch waits for it to end. */
  blocked: boolean;
  enable: () => Promise<boolean>;
  choose: (patch: WingmanConfigPatch) => void | Promise<unknown>;
  refresh: () => Promise<unknown>;
}

/** Acts on the live arrival from a sign-in or subscribe that began in the Wingman setup: switches to Wingman Pro once, on whichever Wingman screen is open, and re-reads the status a few times while the service's billing view catches up. */
export function useWingmanProArrival({ status, entitled, blocked, enable, choose, refresh }: ProArrivalInput): void {
  const arrivalAt = useSyncExternalStore(subscribeWingmanProArrival, getWingmanProArrivalAt);
  const premium = status ? premiumProvider(status) : null;
  const premiumId = premium?.id ?? null;
  const modelId = premium?.models[0]?.id;
  const handled = useRef<number | null>(null);

  // Reads at run time: an expired arrival is dropped instead of acted on.
  useEffect(() => {
    if (arrivalAt === null) return;
    if (!wingmanProArrivalFresh(arrivalAt)) { clearWingmanProArrival(); return; }
    if (!entitled || premiumId === null || blocked || status === null || handled.current === arrivalAt) return;
    handled.current = arrivalAt;
    const alreadyPro = status.provider === premiumId;
    clearWingmanProIntent();
    if (alreadyPro) return;
    void enable().then((ok) => { if (ok) return choose({ provider: premiumId, model: modelId }); });
  }, [arrivalAt, entitled, premiumId, modelId, blocked]); // eslint-disable-line react-hooks/exhaustive-deps

  const waiting = arrivalAt !== null && entitled && premiumId === null;
  useEffect(() => {
    if (!waiting) return undefined;
    let attempts = 0;
    const timer = window.setInterval(() => {
      if (!wingmanProArrivalFresh(getWingmanProArrivalAt())) { window.clearInterval(timer); return; }
      attempts += 1;
      void refresh();
      if (attempts >= RETRY_MAX) window.clearInterval(timer);
    }, RETRY_MS);
    return () => window.clearInterval(timer);
  }, [waiting, refresh]);
}
