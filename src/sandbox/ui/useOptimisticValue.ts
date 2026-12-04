import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { OPTIMISTIC_ACK_MS } from './hostHelpers';

interface Options {
  /** While true (a drag in progress), the worker's value is neither adopted nor allowed to revert the local one. */
  hold?: MutableRefObject<boolean>;
}

/**
 * A value the user changes locally at once while the worker round trip is still in flight (remote
 * panels take 100ms and more). It returns to the worker's value whenever that value changes, or
 * when the worker has not changed it within the ack window (the app refused the change).
 * `keyOf` compares incoming values by content, since an array prop arrives as a new object on
 * every worker message.
 */
export function useOptimisticValue<T>(incoming: T, keyOf: (v: T) => unknown = (v) => v, opts: Options = {}): [T, (next: T) => void] {
  const key = keyOf(incoming);
  const holding = opts.hold?.current === true;
  const [state, setState] = useState({ key, local: incoming, seq: 0, pending: false });
  const fresh = Object.is(state.key, key);
  // Adjusting state during render is the supported way to reset it when a prop changes.
  if (!fresh && !holding) setState({ key, local: incoming, seq: state.seq, pending: false });
  const incomingRef = useRef(incoming);
  incomingRef.current = incoming;
  const holdRef = opts.hold;

  useEffect(() => {
    if (!state.pending) return;
    const id = window.setTimeout(() => {
      if (holdRef?.current) return;
      setState((s) => ({ ...s, local: incomingRef.current, pending: false }));
    }, OPTIMISTIC_ACK_MS);
    return () => window.clearTimeout(id);
  }, [state.pending, state.seq, holdRef]);

  const set = useCallback((next: T) => setState((s) => ({ ...s, local: next, seq: s.seq + 1, pending: true })), []);
  return [fresh || holding ? state.local : incoming, set];
}
