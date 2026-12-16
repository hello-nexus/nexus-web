import { afterEach, describe, expect, it } from 'vitest';
import { INITIAL_THERMALS_SELECTION } from './thermalsHelpers';
import { stashThermalsSelection, takeThermalsSelection } from './thermalsSelectionMemory';

describe('thermalsSelectionMemory', () => {
  afterEach(() => { takeThermalsSelection(); });

  it('starts with nothing selected when nothing was stashed (a plain remount)', () => {
    expect(takeThermalsSelection()).toEqual(INITIAL_THERMALS_SELECTION);
  });

  it('hands back the stashed selection once, then starts fresh', () => {
    stashThermalsSelection({ group: 'loads', selectedId: 'u2' });
    expect(takeThermalsSelection()).toEqual({ group: 'loads', selectedId: 'u2' });
    expect(takeThermalsSelection()).toEqual(INITIAL_THERMALS_SELECTION);
  });
});
