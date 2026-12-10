import { describe, expect, it } from 'vitest';
import { isOtherProfileResponse } from './deviceListGuard';

describe('isOtherProfileResponse', () => {
  it('flags a response for a different profile', () => {
    expect(isOtherProfileResponse('default', 'ghost')).toBe(true);
  });

  it('accepts a response for the same profile', () => {
    expect(isOtherProfileResponse('ghost', 'ghost')).toBe(false);
  });

  it('accepts a response with no id, as an older service sends', () => {
    expect(isOtherProfileResponse(undefined, 'ghost')).toBe(false);
  });

  it('accepts anything while the page has no profile id yet', () => {
    expect(isOtherProfileResponse('ghost', undefined)).toBe(false);
    expect(isOtherProfileResponse('ghost', '')).toBe(false);
  });
});
