import { useLayoutEffect, useRef } from 'react';

// Ref for a scroll container that is reused across tabs: when `tabKey` changes
// the container jumps back to the top. Skips the first render so a deep-link
// that scrolls to an anchor on mount is not undone.
export function useScrollTopOnChange<T extends HTMLElement>(tabKey: unknown) {
  const ref = useRef<T>(null);
  const prev = useRef(tabKey);
  useLayoutEffect(() => {
    if (Object.is(prev.current, tabKey)) return;
    prev.current = tabKey;
    if (ref.current) ref.current.scrollTop = 0;
  }, [tabKey]);
  return ref;
}
