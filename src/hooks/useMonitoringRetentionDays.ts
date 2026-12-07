import { useEffect, useState } from 'react';
import { fetchMonitoringHistory, getMonitoringRetentionDays } from '../api/monitoringHistory';

let inFlight: Promise<unknown> | null = null;

/** Days of monitoring history the service keeps (a user setting), refreshed on mount. */
export function useMonitoringRetentionDays(): number {
  const [days, setDays] = useState(getMonitoringRetentionDays);
  useEffect(() => {
    let cancelled = false;
    if (!inFlight) {
      const now = Date.now();
      inFlight = fetchMonitoringHistory({ from: now - 1_000, to: now, series: 'fps', maxPoints: 1 })
        .finally(() => { inFlight = null; });
    }
    inFlight.then(() => { if (!cancelled) setDays(getMonitoringRetentionDays()); }, () => {});
    return () => { cancelled = true; };
  }, []);
  return days;
}
