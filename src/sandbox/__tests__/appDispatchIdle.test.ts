import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetDispatchIdleForTests, afterDispatchesSettle, beginDispatch } from '../appDispatchIdle';

describe('appDispatchIdle', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { _resetDispatchIdleForTests(); vi.useRealTimers(); });

  it('runs at once when nothing is in flight', () => {
    const fn = vi.fn();
    afterDispatchesSettle(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('waits for the last in-flight dispatch, then a macrotask', () => {
    const fn = vi.fn();
    const a = beginDispatch();
    const b = beginDispatch();
    afterDispatchesSettle(fn);
    a();
    vi.runAllTimers();
    expect(fn).not.toHaveBeenCalled();
    b();
    expect(fn).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('counts a dispatch once however often it is ended', () => {
    const fn = vi.fn();
    const a = beginDispatch();
    beginDispatch();
    afterDispatchesSettle(fn);
    a();
    a();
    vi.runAllTimers();
    expect(fn).not.toHaveBeenCalled();
  });
});
