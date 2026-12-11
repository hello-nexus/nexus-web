/**
 * Where a Home card or example points. One small data object per target, resolved to an in-app route in
 * resolveHomeTarget below, so moving to the deep-link contract (time range and app filter) is a change to this file only.
 */
export type HomePlace = 'monitoring' | 'diagnostics' | 'cooling' | 'screentime' | 'frames';

export interface HomeTarget {
  place: HomePlace;
  with?: { sub?: string; range?: '7d' | '30d'; app?: string };
}

export interface HomeRoute { view: string; subtab: string | null }

/** The route for a target. Only the place and subtab are honored today; range and app wait for the deep-link contract. */
export function resolveHomeTarget(target: HomeTarget): HomeRoute {
  return { view: target.place, subtab: target.with?.sub ?? null };
}
