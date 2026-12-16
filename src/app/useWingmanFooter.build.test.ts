import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A cold module graph per flavor is slow under load.
vi.setConfig({ testTimeout: 30_000 });

// The footer hook is chosen when the module loads, so each flavor gets a fresh module graph.
const build = vi.hoisted(() => ({ wingman: false }));
vi.mock('../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.wingman; } }));

const live = vi.hoisted(() => vi.fn());
vi.mock('./useWingmanFooterLive', () => ({ useWingmanFooterLive: live }));

async function loadHook() {
  vi.resetModules();
  return (await import('./useWingmanFooter')).useWingmanFooter;
}

beforeEach(() => {
  live.mockReset();
  live.mockReturnValue({ show: true, working: false, badge: 2, badgeTracked: true });
});

describe('useWingmanFooter', () => {
  it('shows no footer row in the public flavor and never runs the Scan reads behind it', async () => {
    build.wingman = false;
    const useWingmanFooter = await loadHook();
    const { result } = renderHook(() => useWingmanFooter(true, false));
    expect(result.current).toEqual({ show: false, working: false, badge: 0, badgeTracked: false });
    expect(live).not.toHaveBeenCalled();
  });

  it('runs the live footer in a Wingman build', async () => {
    build.wingman = true;
    const useWingmanFooter = await loadHook();
    const { result } = renderHook(() => useWingmanFooter(true, false));
    expect(result.current).toEqual({ show: true, working: false, badge: 2, badgeTracked: true });
    expect(live).toHaveBeenCalledWith(true, false);
  });
});
