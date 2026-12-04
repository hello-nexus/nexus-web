import { useCallback, useState } from 'react';

/**
 * A value the user changes locally at once while the worker round trip is still in flight (remote
 * panels take 100ms and more). It returns to the worker's value whenever that value changes.
 * `keyOf` compares incoming values by content, since an array prop arrives as a new object on
 * every worker message.
 */
export function useOptimisticValue<T>(incoming: T, keyOf: (v: T) => unknown = (v) => v): [T, (next: T) => void] {
  const key = keyOf(incoming);
  const [state, setState] = useState({ key, local: incoming });
  const fresh = Object.is(state.key, key);
  // Adjusting state during render is the supported way to reset it when a prop changes.
  if (!fresh) setState({ key, local: incoming });
  const set = useCallback((next: T) => setState((s) => ({ ...s, local: next })), []);
  return [fresh ? state.local : incoming, set];
}
