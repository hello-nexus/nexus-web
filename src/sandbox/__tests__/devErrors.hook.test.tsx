import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { clearDevError, recordDevError, resetDevErrorsForTests, useDevError } from '../devErrors';

afterEach(resetDevErrorsForTests);

describe('useDevError', () => {
  it('follows record and clear for its own app only', () => {
    const { result } = renderHook(() => useDevError('a'));
    expect(result.current).toBeNull();
    act(() => recordDevError('b', new Error('other')));
    expect(result.current).toBeNull();
    act(() => recordDevError('a', new Error('mine')));
    expect(result.current?.message).toBe('mine');
    act(() => clearDevError('a'));
    expect(result.current).toBeNull();
  });
});
