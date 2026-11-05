import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWingmanAsk } from './useWingmanAsk';
import { askWingman } from '../api/wingman';
import { MAX_ASK_CHARS } from '../components/views/WingmanPage/wingmanUtils';

vi.mock('../api/wingman', () => ({ askWingman: vi.fn() }));

beforeEach(() => { vi.clearAllMocks(); });

describe('useWingmanAsk', () => {
  it('blocks a question over the length limit without sending it', async () => {
    const { result } = renderHook(() => useWingmanAsk());

    let outcome: unknown;
    await act(async () => { outcome = await result.current.ask('x'.repeat(MAX_ASK_CHARS + 1)); });

    expect(outcome).toEqual({ kind: 'tooLong' });
    expect(result.current.state).toBe('tooLong');
    expect(askWingman).not.toHaveBeenCalled();
  });

  it('sends a question at the limit', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'busy' });
    const { result } = renderHook(() => useWingmanAsk());

    await act(async () => { await result.current.ask('x'.repeat(MAX_ASK_CHARS)); });

    expect(askWingman).toHaveBeenCalledTimes(1);
  });
});
