import { fetchService } from './service';

/** One app's foreground time inside a temperature bucket. */
export interface TemperatureAppSlice { appName: string; appId: string; ms: number }

export interface TemperatureAppBucket { startUtcMs: number; apps: TemperatureAppSlice[] }

/** GET /diagnostics/temperatures/apps: the foreground apps per bucket on the temperature window grid. Dashboard token only. */
export interface TemperatureAppUsage {
  supported: boolean;
  bucketMinutes: number;
  buckets: TemperatureAppBucket[];
}

export const fetchTemperatureApps = (hours: number) =>
  fetchService<TemperatureAppUsage>(`/diagnostics/temperatures/apps?hours=${hours}`);

export interface SystemBoot { bootId: string }

export const fetchSystemBoot = () => fetchService<SystemBoot>('/system/boot');
