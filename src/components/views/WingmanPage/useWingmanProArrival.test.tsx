import { StrictMode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WingmanStatus } from '../../../api/wingman';
import { clearWingmanProIntent, convertWingmanProIntentToArrival, hasWingmanProArrival, markWingmanProIntent } from '../../../lib/wingmanProIntent';
import { useWingmanProArrival } from './useWingmanProArrival';

const status = (provider: string, providers: WingmanStatus['providers']): WingmanStatus => ({
  available: true, busy: false, provider, model: '', effort: 'medium', providers,
});
const PRO = { id: 'cloud-x', label: 'Pro', available: true, models: [{ id: 'm1', label: 'M1' }] };
const LOCAL = { id: 'ollama', label: 'Local', available: true, models: [{ id: 'l1', label: 'L1' }] };
const arrive = () => { markWingmanProIntent(); convertWingmanProIntentToArrival(); };

const setup = (over: Partial<Parameters<typeof useWingmanProArrival>[0]> = {}, wrap = false) => {
  const props = { status: status('ollama', [LOCAL, PRO]), entitled: true, enable: vi.fn().mockResolvedValue(true), choose: vi.fn(), refresh: vi.fn().mockResolvedValue(undefined), ...over };
  const view = renderHook(() => useWingmanProArrival(props), wrap ? { wrapper: StrictMode } : undefined);
  return { props, ...view };
};

beforeEach(() => { clearWingmanProIntent(); });

describe('useWingmanProArrival', () => {
  it('switches a Wingman Local user to Wingman Pro on arrival, with no setup screen mounted, once even under StrictMode', async () => {
    arrive();
    const { props } = setup({}, true);
    await waitFor(() => expect(props.choose).toHaveBeenCalledWith({ provider: 'cloud-x', model: 'm1' }));
    expect(props.choose).toHaveBeenCalledTimes(1);
    expect(props.enable).toHaveBeenCalledTimes(1);
    expect(hasWingmanProArrival()).toBe(false);
  });

  it('never switches for an account billing does not show as entitled', () => {
    arrive();
    const { props } = setup({ entitled: false });
    expect(props.enable).not.toHaveBeenCalled();
    expect(props.choose).not.toHaveBeenCalled();
  });

  it('does nothing without arriving from a choice', () => {
    const { props } = setup();
    expect(props.choose).not.toHaveBeenCalled();
  });

  it('only drops the arrival when Wingman Pro is already the provider', () => {
    arrive();
    const { props } = setup({ status: status('cloud-x', [LOCAL, PRO]) });
    expect(props.choose).not.toHaveBeenCalled();
    expect(hasWingmanProArrival()).toBe(false);
  });

  it('re-reads the status a bounded number of times while entitled but the provider has not appeared', () => {
    vi.useFakeTimers();
    try {
      arrive();
      const { props } = setup({ status: status('ollama', [LOCAL]) });
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(props.refresh).toHaveBeenCalledTimes(5);
    } finally { vi.useRealTimers(); }
  });

  it('does not poll without an arrival', () => {
    vi.useFakeTimers();
    try {
      const { props } = setup({ status: status('ollama', [LOCAL]) });
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(props.refresh).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});
