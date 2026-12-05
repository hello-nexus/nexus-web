import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetDispatchIdleForTests, afterSwitchDispatches, beginSwitchDispatch, SWITCH_HOLD_MAX_MS } from '../appDispatchIdle';

describe('appDispatchIdle', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { _resetDispatchIdleForTests(); vi.useRealTimers(); });

  it('runs at once when no switch request is outstanding', () => {
    const fn = vi.fn();
    afterSwitchDispatches(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('runs as soon as the last outstanding switch settles, with no further wait', () => {
    const fn = vi.fn();
    const a = beginSwitchDispatch();
    const b = beginSwitchDispatch();
    afterSwitchDispatches(fn);
    a();
    expect(fn).not.toHaveBeenCalled();
    b();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('counts a request once however often it is ended', () => {
    const fn = vi.fn();
    const a = beginSwitchDispatch();
    beginSwitchDispatch();
    afterSwitchDispatches(fn);
    a();
    a();
    expect(fn).not.toHaveBeenCalled();
  });

  it('waits only for the requests outstanding when the reset arrived, so later ones cannot starve it', () => {
    const fn = vi.fn();
    const first = beginSwitchDispatch();
    afterSwitchDispatches(fn);
    const later = beginSwitchDispatch();
    first();
    expect(fn).toHaveBeenCalledTimes(1);
    later();
  });

  it('never waits past the bound for a request that hangs', () => {
    const fn = vi.fn();
    beginSwitchDispatch();
    afterSwitchDispatches(fn);
    vi.advanceTimersByTime(SWITCH_HOLD_MAX_MS - 1);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('a waiter that throws does not stop the next one', () => {
    const next = vi.fn();
    const a = beginSwitchDispatch();
    afterSwitchDispatches(() => { throw new Error('boom'); });
    afterSwitchDispatches(next);
    a();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
