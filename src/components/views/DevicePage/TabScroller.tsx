import type { ReactNode } from 'react';
import { useScrollTopOnChange } from '../../../hooks/useScrollTopOnChange';

// A scroll container that returns to the top whenever `tabKey` changes. Pass the
// tab the page actually displays, so a fallback switch resets too.
export function TabScroller({ tabKey, className, children }: { tabKey: string; className?: string; children: ReactNode }) {
  const ref = useScrollTopOnChange<HTMLDivElement>(tabKey);
  return <div ref={ref} className={className}>{children}</div>;
}
