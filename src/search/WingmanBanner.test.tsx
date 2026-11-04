import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { shouldShowWingmanBanner, WINGMAN_BANNER_HINT_ID } from './WingmanBanner';
import { resetOnboardingHintSession, useOnboardingHint } from '../hooks/useOnboardingHint';

let dismissedHints: string[] = [];
vi.mock('../api/onboarding', () => ({
  fetchOnboardingStatus: vi.fn(async () => ({ completed: true, dismissedHints })),
  dismissOnboardingHint: vi.fn(async (id: string) => {
    dismissedHints = [...dismissedHints, id];
    return { status: 200, body: { completed: true, dismissedHints } };
  }),
}));

const base = { devTools: true, online: true, available: false, dismissed: false as boolean | null };

describe('shouldShowWingmanBanner', () => {
  it('shows only while not set up, open, online and in a dev build', () => {
    expect(shouldShowWingmanBanner(base)).toBe(true);
    expect(shouldShowWingmanBanner({ ...base, available: true })).toBe(false);
    expect(shouldShowWingmanBanner({ ...base, available: undefined })).toBe(false);
    expect(shouldShowWingmanBanner({ ...base, dismissed: true })).toBe(false);
    expect(shouldShowWingmanBanner({ ...base, dismissed: null })).toBe(false);
    expect(shouldShowWingmanBanner({ ...base, devTools: false })).toBe(false);
    expect(shouldShowWingmanBanner({ ...base, online: false })).toBe(false);
  });
});

describe('banner dismissal through the onboarding hint store', () => {
  beforeEach(() => {
    dismissedHints = [];
    resetOnboardingHintSession();
  });

  it('survives a restart while the service lists it, and returns once the service list is cleared by a reset', async () => {
    const first = renderHook(() => useOnboardingHint(WINGMAN_BANNER_HINT_ID));
    await waitFor(() => expect(first.result.current.dismissed).toBe(false));
    act(() => first.result.current.dismiss());
    await waitFor(() => expect(dismissedHints).toContain(WINGMAN_BANNER_HINT_ID));
    first.unmount();

    resetOnboardingHintSession();
    const restarted = renderHook(() => useOnboardingHint(WINGMAN_BANNER_HINT_ID));
    await waitFor(() => expect(restarted.result.current.dismissed).toBe(true));
    restarted.unmount();

    dismissedHints = [];
    resetOnboardingHintSession();
    const afterReset = renderHook(() => useOnboardingHint(WINGMAN_BANNER_HINT_ID));
    await waitFor(() => expect(afterReset.result.current.dismissed).toBe(false));
  });
});
