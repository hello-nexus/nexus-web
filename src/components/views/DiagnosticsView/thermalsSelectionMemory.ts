import { INITIAL_THERMALS_SELECTION, type ThermalsSelection } from './thermalsHelpers';

let stashed: ThermalsSelection | null = null;

/** Keeps the Thermals selection for the one round trip through the Pair remote page. */
export const stashThermalsSelection = (sel: ThermalsSelection): void => { stashed = sel; };

/** The stashed selection, once: the next Diagnostics mount takes it, so any other navigation starts fresh. */
export function takeThermalsSelection(): ThermalsSelection {
  const sel = stashed ?? INITIAL_THERMALS_SELECTION;
  stashed = null;
  return sel;
}
