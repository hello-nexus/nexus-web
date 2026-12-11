import { useEffect, useMemo, useState } from 'react';
import { fetchMonitoringHistoryApps } from '../../../api/monitoringHistoryApps';
import { fetchDiagnosticsSmart, fetchDiagnosticsSystem, fetchDiagnosticsTemperatures } from '../../../api/diagnostics';
import { fetchFpsSessionsInRange } from '../../../api/fps';
import { fetchGuard } from '../../../api/cooling';
import { fetchSystemBoot, fetchTemperatureApps } from '../../../api/homeInsights';
import { fetchService } from '../../../api/service';
import type { DayBreakdown, DayTotal } from '../../../hooks/useScreenTimeBrowse';
import { EMPTY_HOME_INPUTS, localDateKey, type HomeInputs } from './homeInsights';
import { HOME_TEMPERATURE_HOURS, HOME_WINDOW_DAYS } from './homeSummary';

const DAY_MS = 86_400_000;
const SESSION_LIMIT = 5000;

/** The last 7 days, read when the tab opens and again whenever the page becomes visible. */
function useWeekRange() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') setNow(Date.now()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  return useMemo(() => ({ from: now - HOME_WINDOW_DAYS * DAY_MS, to: now }), [now]);
}

const settled = <T,>(r: PromiseSettledResult<T>): T | null => (r.status === 'fulfilled' ? r.value : null);

/** Every source of the Home cards, each read once per range and never polled; a source that fails or is sample data stays empty. */
async function loadHomeInputs(fromMs: number, toMs: number): Promise<HomeInputs> {
  const dayKeys = Array.from({ length: HOME_WINDOW_DAYS }, (_, i) => localDateKey(toMs - i * DAY_MS));
  const [apps, temps, tempApps, guard, sessions, range, boot, system, smart, ...days] = await Promise.allSettled([
    fetchMonitoringHistoryApps({ from: fromMs, to: toMs, series: 'cpu', maxPoints: 1 }),
    fetchDiagnosticsTemperatures({ hours: HOME_TEMPERATURE_HOURS }),
    fetchTemperatureApps(HOME_TEMPERATURE_HOURS),
    fetchGuard(),
    fetchFpsSessionsInRange(fromMs, toMs, SESSION_LIMIT),
    fetchService<DayTotal[]>(`/api/screentime/range?from=${dayKeys[dayKeys.length - 1]}&to=${dayKeys[0]}`),
    fetchSystemBoot(),
    fetchDiagnosticsSystem(),
    fetchDiagnosticsSmart(),
    ...dayKeys.map(k => fetchService<DayBreakdown>(`/api/screentime/day/${k}`)),
  ]);
  const appsRes = settled(apps);
  const tempsRes = settled(temps);
  const systemRes = settled(system);
  const smartRes = settled(smart);
  const rangeRes = settled(range);
  return {
    nowMs: toMs,
    fromMs,
    // Sample data from a build without the service must never read as this PC's facts.
    apps: appsRes && !appsRes.mocked && appsRes.data?.supported ? appsRes.data.apps : null,
    temps: tempsRes && !tempsRes.mocked ? tempsRes.data : null,
    tempApps: settled(tempApps),
    guard: settled(guard),
    sessions: settled(sessions)?.sessions ?? [],
    days: days.map(settled).filter((d): d is DayBreakdown => d !== null && Array.isArray(d.hourlyMs)),
    range: Array.isArray(rangeRes) ? rangeRes : [],
    bootId: settled(boot)?.bootId ?? null,
    system: systemRes && !systemRes.mocked ? systemRes.data : null,
    smart: smartRes && !smartRes.mocked ? smartRes.data : null,
  };
}

/** The Home card sources, fetched once on mount and again when the page becomes visible. */
export function useHomeInputs(enabled: boolean): HomeInputs {
  const range = useWeekRange();
  const [inputs, setInputs] = useState<HomeInputs>(EMPTY_HOME_INPUTS);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void loadHomeInputs(range.from, range.to).then(r => { if (live) setInputs(r); }).catch(() => undefined);
    return () => { live = false; };
  }, [enabled, range]);
  return inputs;
}
