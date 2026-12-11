import { useEffect, useRef } from 'react';
import { useAppBilling } from './appBilling';
import { hasProAccess } from './proAccess';
import {
  checkoutAbandoned, clearWingmanProIntent, convertWingmanProIntentToArrival, hasWingmanProIntent, stepIntentAccount, type IntentBilling,
} from './wingmanProIntent';

/** Keeps the Wingman Pro intent honest: dropped on an account change or an abandoned checkout, and a sign-in that completes with it held returns to Wingman. */
export function useWingmanProIntent(accountId: string | null, returnToWingman: () => void): void {
  const { access } = useAppBilling();
  const prevAccount = useRef(accountId);
  const prevBilling = useRef<IntentBilling>({ status: access.status, embed: access.status === 'on' ? access.embed : null, waiting: access.status === 'on' ? access.waiting : null });
  const back = useRef(returnToWingman);
  useEffect(() => { back.current = returnToWingman; });

  useEffect(() => {
    const step = stepIntentAccount(prevAccount.current, accountId, hasWingmanProIntent());
    prevAccount.current = accountId;
    if (step === 'clear') clearWingmanProIntent();
    else if (step === 'route' && convertWingmanProIntentToArrival()) back.current();
  }, [accountId]);

  useEffect(() => {
    const next: IntentBilling = access.status === 'on'
      ? { status: access.status, embed: access.embed, waiting: access.waiting, pro: hasProAccess(access.me), timedOut: access.timedOut }
      : { status: access.status };
    if (checkoutAbandoned(prevBilling.current, next)) clearWingmanProIntent();
    prevBilling.current = next;
  }, [access]);
}
