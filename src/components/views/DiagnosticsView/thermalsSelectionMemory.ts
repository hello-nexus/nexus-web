import { INITIAL_THERMALS_SELECTION, type ThermalsSelection } from './thermalsHelpers';

let remembered: ThermalsSelection = INITIAL_THERMALS_SELECTION;

/** The Thermals selection the user left, kept for the session so Back from the Pair remote page lands on the same sensor. */
export const readThermalsSelection = (): ThermalsSelection => remembered;
export const writeThermalsSelection = (next: ThermalsSelection): void => { remembered = next; };
