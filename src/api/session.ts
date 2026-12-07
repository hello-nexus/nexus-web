import { fetchService, postService } from './service';

/**
 * The dashboard route to restore when a window reopens. Held in the service's
 * process memory, so it survives closing the window but not a service start -
 * a system boot or a proper shutdown lands on home.
 */
export interface LastRoute {
  path: string;
  /** The page was in fullscreen (focus) mode. */
  fullscreen: boolean;
}

export async function fetchLastRoute(): Promise<LastRoute> {
  const result = await fetchService<Partial<LastRoute>>('/session/last-route');
  return { path: result?.path ?? '', fullscreen: result?.fullscreen === true };
}

export function saveLastRoute(path: string, fullscreen = false): Promise<LastRoute | null> {
  return postService<LastRoute>('/session/last-route', { path, fullscreen });
}
