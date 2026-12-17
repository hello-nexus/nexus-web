import { describe, expect, it, vi } from 'vitest';
import { wingmanEditHandler } from './effectEditRouting';

describe('wingmanEditHandler', () => {
  it('opens the Lighting effects tab on that effect', () => {
    const navigate = vi.fn();
    wingmanEditHandler(true, navigate)!({ id: 'wmbeacon' });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('wingman', { tab: 'lighting:wmbeacon' });
  });

  it('has no handler in the public flavor or where the page cannot navigate', () => {
    expect(wingmanEditHandler(false, vi.fn())).toBeUndefined();
    expect(wingmanEditHandler(true, undefined)).toBeUndefined();
  });
});
