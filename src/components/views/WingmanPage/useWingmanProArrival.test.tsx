import { StrictMode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WingmanStatus } from '../../../api/wingman';
import {
  clearWingmanProIntent, convertWingmanProIntentToArrival, getWingmanProArrivalAt, markWingmanProIntent,
} from '../../../lib/wingmanProIntent';
import { useWingmanProArrival } from './useWingmanProArrival';

type Input = Parameters<typeof useWingmanProArrival>[0];
const status = (provider: string, providers: WingmanStatus['providers']): WingmanStatus => ({
  available: true, busy: false, provider, model: '', effort: 'medium', providers,
});
const PRO = { id: 'cloud-x', label: 'Pro', available: true, models: [{ id: 'm1', label: 'M1' }] };
const LOCAL = { id: 'ollama', label: 'Local', available: true, models: [{ id: 'l1', label: 'L1' }] };
const arrive = (at?: number) => { markWingmanProIntent(at); convertWingmanProIntentToArrival(at === undefined ? undefined : at + 1); };

const setup = (over: Partial<Input> = {}, wrap = false) => {
  const props: Input = { status: status('ollama', [LOCAL, PRO]), entitled: true, blocked: false, enable: vi.fn().mockResolvedValue(true), choose: vi.fn(), refresh: vi.fn().mockResolvedValue(undefined), ...over };
  const view = renderHook((p: Input) => useWingmanProArrival(p), { initialProps: props, wrapper: wrap ? StrictMode : undefined });
  return { props, ...view };
};

beforeEach(() => { clearWingmanProIntent(); });

describe('useWingmanProArrival', () => {
  it('switches once when the arrival lands while the page stays mounted, even under StrictMode, and consumes it', async () => {
    const { props } = setup({}, true);
    expect(props.choose).not.toHaveBeenCalled();
    act(() => { arrive(); });
    await waitFor(() => expect(props.choose).toHaveBeenCalledWith({ provider: 'cloud-x', model: 'm1' }));
    expect(props.choose).toHaveBeenCalledTimes(1);
    expect(props.enable).toHaveBeenCalledTimes(1);
    expect(getWingmanProArrivalAt()).toBeNull();
  });

  it('switches a Wingman Local user whose page was not showing the setup', async () => {
    arrive();
    const { props } = setup();
    await waitFor(() => expect(props.choose).toHaveBeenCalledTimes(1));
  });

  it('does not switch after the user explicitly chose Local, even when Pro shows up later', () => {
    const { props, rerender } = setup({ status: status('ollama', [LOCAL]) });
    act(() => { arrive(); });
    act(() => { clearWingmanProIntent(); });
    rerender({ ...props, status: status('ollama', [LOCAL, PRO]) });
    expect(props.enable).not.toHaveBeenCalled();
    expect(props.choose).not.toHaveBeenCalled();
  });

  it('does nothing with an expired arrival and drops it', () => {
    arrive(Date.now() - 10 * 60 * 1000);
    const { props } = setup();
    expect(props.choose).not.toHaveBeenCalled();
    expect(getWingmanProArrivalAt()).toBeNull();
  });

  it('waits while an ask or a Local setup is under way and then switches', async () => {
    arrive();
    const { props, rerender } = setup({ blocked: true });
    expect(props.enable).not.toHaveBeenCalled();
    rerender({ ...props, blocked: false });
    await waitFor(() => expect(props.choose).toHaveBeenCalledTimes(1));
  });

  it('never switches for an account billing does not show as entitled', () => {
    arrive();
    const { props } = setup({ entitled: false });
    expect(props.enable).not.toHaveBeenCalled();
    expect(props.choose).not.toHaveBeenCalled();
  });

  it('does nothing without an arrival', () => {
    const { props } = setup();
    expect(props.choose).not.toHaveBeenCalled();
  });

  it('only drops the arrival when Wingman Pro is already the provider', () => {
    arrive();
    const { props } = setup({ status: status('cloud-x', [LOCAL, PRO]) });
    expect(props.choose).not.toHaveBeenCalled();
    expect(getWingmanProArrivalAt()).toBeNull();
  });

  it('re-reads the status a bounded number of times while entitled but the provider has not appeared', () => {
    vi.useFakeTimers();
    try {
      arrive(Date.now());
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
