import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistStatus } from '../sandbox/supportAssistClient';

const fetchStatus = vi.fn<() => Promise<AssistStatus | null>>();

vi.mock('../sandbox/supportAssistClient', () => ({
  ASSIST_STATUS_CHANGED_EVENT: 'nexus:assist-status-changed',
  fetchSupportAssistStatus: () => fetchStatus(),
}));

const status = (state: AssistStatus['state']): AssistStatus => ({
  state, offerRemainingSeconds: 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'x', canExtend: false, extended: false,
});

describe('assist host status poll', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchStatus.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('reads once while nothing is offered, then stops until something changes', async () => {
    fetchStatus.mockResolvedValue(status('off'));
    const { useAssistHostStatus } = await import('./assistHostStatus');
    const { unmount } = renderHook(() => useAssistHostStatus());
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(fetchStatus).toHaveBeenCalledTimes(1);

    fetchStatus.mockResolvedValue(status('awaiting_identity_approval'));
    await act(async () => { window.dispatchEvent(new Event('nexus:assist-status-changed')); await vi.advanceTimersByTimeAsync(3500); });
    expect(fetchStatus.mock.calls.length).toBeGreaterThan(2);

    fetchStatus.mockResolvedValue(status('ended'));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    const settled = fetchStatus.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(fetchStatus).toHaveBeenCalledTimes(settled);
    unmount();
  });
});
