import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wingmanEditHandler } from './effectEditRouting';
import { subscribeWingmanPrefill, takeWingmanPrefill } from '../../../lib/wingmanPrefill';

describe('wingmanEditHandler', () => {
  beforeEach(() => { takeWingmanPrefill(); });

  it('fills the chat box with the edit request and opens the chat tab', () => {
    const navigate = vi.fn();
    const handler = wingmanEditHandler(true, navigate, name => `Edit my lighting effect "${name}": `)!;
    handler({ name: 'Beacon' });
    expect(navigate).toHaveBeenCalledWith('wingman', { tab: 'chat' });
    expect(takeWingmanPrefill()).toBe('Edit my lighting effect "Beacon": ');
    expect(takeWingmanPrefill()).toBeNull();
  });

  it('wakes a Wingman page that is already mounted', () => {
    const seen = vi.fn(() => takeWingmanPrefill());
    const off = subscribeWingmanPrefill(seen);
    wingmanEditHandler(true, vi.fn(), n => n)!({ name: 'Beacon' });
    expect(seen).toHaveReturnedWith('Beacon');
    off();
  });

  it('has no handler in the public flavor or where the page cannot navigate', () => {
    expect(wingmanEditHandler(false, vi.fn(), n => n)).toBeUndefined();
    expect(wingmanEditHandler(true, undefined, n => n)).toBeUndefined();
  });

  it('never sends the request without the user pressing send: it only waits in the box', () => {
    const navigate = vi.fn();
    wingmanEditHandler(true, navigate, n => n)!({ name: 'x' });
    expect(navigate).toHaveBeenCalledTimes(1);
    takeWingmanPrefill();
  });
});
