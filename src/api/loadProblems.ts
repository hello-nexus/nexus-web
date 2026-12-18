// Client for the service's list of files it could not read in full. Envelope
// style like the other /system routes: the list rides in `problems`.
import { deleteService, fetchService } from './service';

/** Revision frame topic; the payload carries nothing, subscribers refetch the list. */
export const LOAD_PROBLEMS_TOPIC = 'system/load-problems';

export interface LoadProblem {
  id: string;
  /** File name only, e.g. settings.json or profile-ab12cd34.json. */
  file: string;
  /** Top-level sections reset to defaults; empty when the whole file was unreadable. */
  sections: string[];
  /** Where the original was kept, null when no copy could be made. */
  keptPath: string | null;
  at: number;
  /** Set when the file is an app's save, which was moved aside so the app started over; absent from older services. */
  appId?: string | null;
  /** The installed app's manifest name, null when the app is not installed. */
  appName?: string | null;
  /** Set when the file did not read and its last good copy was put back, so nothing started over; absent from older services. */
  restored?: boolean;
}

export interface LoadProblemsResponse {
  error: boolean;
  msg: string;
  problems: LoadProblem[];
}

export const getLoadProblems = () => fetchService<LoadProblemsResponse>('/system/load-problems');

export const dismissLoadProblem = (id: string) =>
  deleteService<{ error: boolean; msg: string }>(`/system/load-problems/${encodeURIComponent(id)}`);
