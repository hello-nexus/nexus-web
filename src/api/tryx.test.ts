import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPost = vi.fn();
vi.mock('./service', () => ({
  fetchService: vi.fn(),
  postService: (...args: unknown[]) => mockPost(...args),
  postServiceForm: vi.fn(),
  resolveHttp: vi.fn(),
}));
vi.mock('./auth', () => ({ getTokenSync: () => null }));

import { setTryxSplitOverlay, setTryxSplitSlideshow, type TryxSplitAreaOverlay } from './tryx';

const overlay: TryxSplitAreaOverlay = {
  overlay: { items: [], font: 'roboto-regular', size: 100, color: '#ffffff', align: 'left', docked: true },
  cpuBadge: true, gpuBadge: false,
  badgeSize: 'large',
  slideshow: { enabled: true, intervalSec: 10, shuffle: false, finishVideos: true, paused: true },
};

describe('split overlay and slideshow posts', () => {
  beforeEach(() => {
    mockPost.mockReset();
    mockPost.mockResolvedValue({ ok: true });
  });

  it('posts the full-screen overlay body beside the badges and never the slideshow', async () => {
    await setTryxSplitOverlay('left', overlay);
    const [path, body] = mockPost.mock.calls[0];
    expect(path).toBe('/tryx/split/overlay');
    expect(body).toEqual({
      area: 'left',
      overlay: overlay.overlay,
      cpuBadge: true,
      gpuBadge: false,
      badgeSize: 'large',
    });
    expect(body).not.toHaveProperty('slideshow');
  });

  it('posts only the four slideshow knobs, never the status-only paused flag', async () => {
    await setTryxSplitSlideshow('right', overlay.slideshow!);
    expect(mockPost).toHaveBeenCalledWith('/tryx/split/slideshow', {
      area: 'right',
      slideshow: { enabled: true, intervalSec: 10, shuffle: false, finishVideos: true },
    });
  });
});
