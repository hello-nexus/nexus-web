import { useEffect, useState } from 'react';
import { fetchMonitoringHistory, getMonitoringRetentionDays, isMonitoringRetentionKnown } from '../api/monitoringHistory';

let inFlight: Promise<unknown> | null = null;

export interface MonitoringRetention {
  days: number;
  /** False until the retention is cached or the refresh on mount has settled. */
  settled: boolean;
}

/** Days of monitoring history the service keeps (a user setting), refreshed on mount. */
export function useMonitoringRetention(): MonitoringRetention {
  const [state, setState] = useState<MonitoringRetention>(() => ({
    days: getMonitoringRetentionDays(),
    settled: isMonitoringRetentionKnown(),
  }));
  useEffect(() => {
    let cancelled = false;
    if (!inFlight) {
      const now = Date.now();
      inFlight = fetchMonitoringHistory({ from: now - 1_000, to: now, series: 'fps', maxPoints: 1 })
        .finally(() => { inFlight = null; });
    }
    const settle = () => { if (!cancelled) setState({ days: getMonitoringRetentionDays(), settled: true }); };
    inFlight.then(settle, settle);
    return () => { cancelled = true; };
  }, []);
  return state;
}

export function useMonitoringRetentionDays(): number {
  return useMonitoringRetention().days;
}
