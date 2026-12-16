import { afterEach, describe, expect, it } from 'vitest';
import { INITIAL_THERMALS_SELECTION } from './thermalsHelpers';
import { readThermalsSelection, writeThermalsSelection } from './thermalsSelectionMemory';

describe('thermalsSelectionMemory', () => {
  afterEach(() => writeThermalsSelection(INITIAL_THERMALS_SELECTION));

  it('starts at the initial selection', () => {
    expect(readThermalsSelection()).toEqual(INITIAL_THERMALS_SELECTION);
  });

  it('returns the selection last written, so a remounted Diagnostics page lands on the same sensor', () => {
    writeThermalsSelection({ group: 'loads', selectedId: 'u2' });
    expect(readThermalsSelection()).toEqual({ group: 'loads', selectedId: 'u2' });
  });
});
