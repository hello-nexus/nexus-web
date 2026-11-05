import type { SearchSignal } from '../../../search/signals';

export interface WingmanDestination {
  /** App view id, as `goView` takes it. */
  view: string;
  /** Subtab of that view. */
  subtab?: string;
  /** Fired after navigating, for a control the route alone cannot open. */
  signal?: SearchSignal;
}

/**
 * Destination ids a Wingman option may open, and the in-app route behind each.
 * The service owns the id list; an id missing here renders no button.
 * `games` is deliberately absent: no page in this app is named for games.
 */
const DESTINATIONS: Readonly<Record<string, WingmanDestination>> = {
  'lighting': { view: 'lighting' },
  'lighting.studio': { view: 'lighting', signal: 'open-studio' },
  'cooling': { view: 'cooling' },
  'monitoring': { view: 'monitoring' },
  'diagnostics': { view: 'diagnostics' },
  'profiles': { view: 'profiles' },
  'settings.wingman': { view: 'settings', subtab: 'wingman' },
};

export function wingmanDestination(id: string): WingmanDestination | null {
  return Object.hasOwn(DESTINATIONS, id) ? DESTINATIONS[id] : null;
}
