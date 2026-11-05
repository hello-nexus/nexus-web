import { useEffect, useState } from 'react';

/** Whole seconds since `sinceMs` (epoch ms), ticking each second; 0 while null. */
export function useElapsedSeconds(sinceMs: number | null): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (sinceMs === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [sinceMs]);
  if (sinceMs === null || now === 0) return 0;
  return Math.max(0, Math.floor((now - sinceMs) / 1000));
}
