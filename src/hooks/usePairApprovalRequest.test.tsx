import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let topicEnabled = false;
let onFrame: (frame: unknown) => void = () => {};
let broadcastEnabled = false;
let onBroadcast: (frame: unknown) => void = () => {};
const decideMock = vi.fn();
const setBroadcastMock = vi.fn();

vi.mock('./useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, enabled: boolean, cb: (frame: unknown) => void) => {
    if (topic === 'panel/phone/pair-broadcast') {
      broadcastEnabled = enabled;
      onBroadcast = cb;
      return;
    }
    topicEnabled = enabled;
    onFrame = cb;
  },
}));

vi.mock('../api/panel', () => ({
  decidePanelPhonePairCode: (...args: unknown[]) => decideMock(...args),
  setPanelPairBroadcast: (...args: unknown[]) => setBroadcastMock(...args),
}));

import { usePairApprovalRequest } from './usePairApprovalRequest';

const request = (over: Record<string, unknown> = {}) => ({
  kind: 'request',
  requestId: 'req-1',
  sas: '654321',
  deviceLabel: 'iPad',
  remoteAddress: '10.0.0.5',
  userAgent: '',
  expiresAt: Date.now() + 60_000,
  reason: '',
  ...over,
});

beforeEach(() => { decideMock.mockReset(); setBroadcastMock.mockReset(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('usePairApprovalRequest', () => {
  it('holds the pending request from a request frame', () => {
    const { result } = renderHook(() => usePairApprovalRequest(true));
    expect(result.current.active).toBeNull();
    act(() => onFrame(request()));
    expect(result.current.active?.sas).toBe('654321');
    expect(topicEnabled).toBe(true);
  });

  it('dismisses on a cancelled frame for that request, whatever the reason', () => {
    const { result } = renderHook(() => usePairApprovalRequest(true));
    act(() => onFrame(request()));
    act(() => onFrame({ kind: 'cancelled', requestId: 'other', reason: 'expired' }));
    expect(result.current.active).not.toBeNull();
    act(() => onFrame({ kind: 'cancelled', requestId: 'req-1', reason: 'host-denied' }));
    expect(result.current.active).toBeNull();
  });

  it('sends the decision and clears the prompt on success', async () => {
    decideMock.mockResolvedValueOnce({ status: 'approved' });
    const { result } = renderHook(() => usePairApprovalRequest(true));
    act(() => onFrame(request()));
    await act(async () => { await result.current.decide(true); });
    expect(decideMock).toHaveBeenCalledWith('req-1', true);
    expect(result.current.active).toBeNull();
  });

  it('sends a denial', async () => {
    decideMock.mockResolvedValueOnce({ status: 'denied' });
    const { result } = renderHook(() => usePairApprovalRequest(true));
    act(() => onFrame(request()));
    await act(async () => { await result.current.decide(false); });
    expect(decideMock).toHaveBeenCalledWith('req-1', false);
    expect(result.current.active).toBeNull();
  });

  it('keeps the prompt and reports an error when the decision fails', async () => {
    decideMock.mockRejectedValueOnce(new Error('network'));
    const { result } = renderHook(() => usePairApprovalRequest(true));
    act(() => onFrame(request()));
    await act(async () => { await result.current.decide(true); });
    expect(result.current.active).not.toBeNull();
    expect(result.current.error).toBe('phonePair.code.errorDecide');
  });

  it('expires at the request deadline', () => {
    const { result } = renderHook(() => usePairApprovalRequest(true));
    act(() => onFrame(request({ expiresAt: Date.now() + 5000 })));
    act(() => { vi.advanceTimersByTime(5001); });
    expect(result.current.active).toBeNull();
  });

  it('drops the prompt when the surface can no longer answer it', () => {
    const { result, rerender } = renderHook(({ on }) => usePairApprovalRequest(on), { initialProps: { on: true } });
    act(() => onFrame(request()));
    rerender({ on: false });
    expect(result.current.active).toBeNull();
    expect(topicEnabled).toBe(false);
  });

  describe('turning off Find on Wi-Fi', () => {
    it('is offered only for a Find on Wi-Fi request while discovery is on', () => {
      const { result } = renderHook(() => usePairApprovalRequest(true));
      act(() => onFrame(request({ source: 'wifi', wifiDiscoveryOn: true })));
      expect(result.current.offerDiscoveryOff).toBe(true);
      for (const over of [
        { source: 'code', wifiDiscoveryOn: true },
        { source: 'qr', wifiDiscoveryOn: true },
        { source: 'usb', wifiDiscoveryOn: true },
        { source: 'wifi', wifiDiscoveryOn: false },
        {},
      ]) {
        act(() => onFrame(request({ requestId: 'req-2', ...over })));
        expect(result.current.offerDiscoveryOff).toBe(false);
      }
    });

    it('is withdrawn when Find on Wi-Fi is turned off on another surface', () => {
      const { result } = renderHook(() => usePairApprovalRequest(true));
      expect(broadcastEnabled).toBe(false);
      act(() => onFrame(request({ source: 'wifi', wifiDiscoveryOn: true })));
      expect(broadcastEnabled).toBe(true);
      act(() => onBroadcast({ mode: 'never', untilUnixSeconds: 0 }));
      expect(result.current.offerDiscoveryOff).toBe(false);
    });

    it.each([true, false])('sets Find on Wi-Fi to Never, then sends the decision (approved=%s)', async approved => {
      setBroadcastMock.mockResolvedValueOnce({ mode: 'never', untilUnixSeconds: 0 });
      decideMock.mockResolvedValueOnce({ status: approved ? 'approved' : 'denied' });
      const { result } = renderHook(() => usePairApprovalRequest(true));
      act(() => onFrame(request({ source: 'wifi', wifiDiscoveryOn: true })));
      await act(async () => { await result.current.decide(approved, true); });
      expect(setBroadcastMock).toHaveBeenCalledWith('never');
      expect(setBroadcastMock.mock.invocationCallOrder[0]).toBeLessThan(decideMock.mock.invocationCallOrder[0]);
      expect(decideMock).toHaveBeenCalledWith('req-1', approved);
      expect(result.current.active).toBeNull();
    });

    it('leaves Find on Wi-Fi alone when the box is not ticked, or for a code request', async () => {
      decideMock.mockResolvedValue({ status: 'approved' });
      const { result } = renderHook(() => usePairApprovalRequest(true));
      act(() => onFrame(request({ source: 'wifi', wifiDiscoveryOn: true })));
      await act(async () => { await result.current.decide(true); });
      act(() => onFrame(request({ requestId: 'req-2', source: 'code', wifiDiscoveryOn: true })));
      await act(async () => { await result.current.decide(true, true); });
      expect(setBroadcastMock).not.toHaveBeenCalled();
      expect(decideMock).toHaveBeenCalledTimes(2);
    });

    it('keeps the prompt undecided when Find on Wi-Fi cannot be turned off', async () => {
      setBroadcastMock.mockResolvedValueOnce(null);
      const { result } = renderHook(() => usePairApprovalRequest(true));
      act(() => onFrame(request({ source: 'wifi', wifiDiscoveryOn: true })));
      await act(async () => { await result.current.decide(true, true); });
      expect(decideMock).not.toHaveBeenCalled();
      expect(result.current.active).not.toBeNull();
      expect(result.current.error).toBe('phonePair.code.errorDiscoveryOff');
    });
  });
});
