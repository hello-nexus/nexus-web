import { describe, expect, it } from 'vitest';
import { clearWingmanProIntent, hasWingmanProIntent, markWingmanProIntent } from './wingmanProIntent';

describe('wingmanProIntent', () => {
  it('is held from the choice until it is cleared', () => {
    clearWingmanProIntent();
    expect(hasWingmanProIntent()).toBe(false);
    markWingmanProIntent();
    expect(hasWingmanProIntent()).toBe(true);
    clearWingmanProIntent();
    expect(hasWingmanProIntent()).toBe(false);
  });
});
