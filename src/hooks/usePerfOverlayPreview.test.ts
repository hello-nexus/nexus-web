import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePerfOverlayPreview } from './usePerfOverlayPreview';
import { setPerfOverlayPreview } from '../api/perfOverlay';

vi.mock('../api/perfOverlay', () => ({ setPerfOverlayPreview: vi.fn(async () => ({})) }));

const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('usePerfOverlayPreview', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(setPerfOverlayPreview).mockClear();
    setHidden(false);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does nothing while inactive', () => {
    renderHook(() => usePerfOverlayPreview(false));
    vi.advanceTimersByTime(20000);
    expect(setPerfOverlayPreview).not.toHaveBeenCalled();
  });

  it('starts the lease at once and renews every 5 seconds', () => {
    renderHook(() => usePerfOverlayPreview(true));
    expect(setPerfOverlayPreview).toHaveBeenCalledTimes(1);
    expect(setPerfOverlayPreview).toHaveBeenLastCalledWith(true);
    vi.advanceTimersByTime(4999);
    expect(setPerfOverlayPreview).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(setPerfOverlayPreview).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10000);
    expect(setPerfOverlayPreview).toHaveBeenCalledTimes(4);
  });

  it('releases the lease on unmount and stops renewing', () => {
    const { unmount } = renderHook(() => usePerfOverlayPreview(true));
    vi.mocked(setPerfOverlayPreview).mockClear();
    unmount();
    expect(setPerfOverlayPreview).toHaveBeenCalledTimes(1);
    expect(setPerfOverlayPreview).toHaveBeenCalledWith(false);
    vi.advanceTimersByTime(20000);
    expect(setPerfOverlayPreview).toHaveBeenCalledTimes(1);
  });

  it('releases when disabled and restarts when enabled again', () => {
    const { rerender } = renderHook(({ on }) => usePerfOverlayPreview(on), { initialProps: { on: true } });
    vi.mocked(setPerfOverlayPreview).mockClear();
    rerender({ on: false });
    expect(setPerfOverlayPreview).toHaveBeenCalledWith(false);
    rerender({ on: true });
    expect(setPerfOverlayPreview).toHaveBeenLastCalledWith(true);
  });

  it('releases while the page is hidden and resumes when visible', () => {
    renderHook(() => usePerfOverlayPreview(true));
    vi.mocked(setPerfOverlayPreview).mockClear();
    act(() => setHidden(true));
    expect(setPerfOverlayPreview).toHaveBeenCalledWith(false);
    vi.advanceTimersByTime(20000);
    expect(setPerfOverlayPreview).toHaveBeenCalledTimes(1);
    act(() => setHidden(false));
    expect(setPerfOverlayPreview).toHaveBeenLastCalledWith(true);
  });
});
