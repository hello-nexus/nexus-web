/** Where a Home card points: a place and the context that frames it, mapped to the deep-link contract in homeOpenArgs. */
export type HomePlace = 'monitoring' | 'diagnostics' | 'cooling' | 'screentime' | 'frames' | 'lighting' | 'devices' | 'profiles' | 'settings';

export interface HomeTarget {
  place: HomePlace;
  with?: { sub?: string; section?: string; range?: '7d' | '30d'; app?: string; game?: string };
}

/** The destination id and params for openDestination. Context a place cannot honor is left out, and the place still opens. */
export function homeOpenArgs(target: HomeTarget): { id: string; params: Record<string, string> } {
  const w = target.with ?? {};
  const params: Record<string, string> = {};
  switch (target.place) {
    case 'monitoring':
      if (w.sub) params.metric = w.sub;
      if (w.range) params.range = w.range;
      if (w.app) params.app = w.app;
      break;
    case 'diagnostics':
      if (w.sub) params.section = w.sub === 'cooling' ? 'thermals' : w.sub;
      break;
    case 'screentime':
      if (w.sub) params.section = w.sub;
      break;
    case 'frames':
      if (w.game) params.game = w.game;
      break;
    case 'settings':
      if (w.section) params.section = w.section;
      break;
    case 'cooling':
    case 'lighting':
    case 'devices':
    case 'profiles':
      break;
  }
  return { id: target.place, params };
}
