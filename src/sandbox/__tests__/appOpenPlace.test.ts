import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const postService = vi.fn();
vi.mock('../../api/diagnostics', () => ({ downloadSupportBundle: vi.fn() }));
vi.mock('../../api/service', () => ({ postService: (...a: unknown[]) => postService(...a) }));

import { createAppDispatch } from '../appDispatch';
import { onOpenPlace, parseOpenPlaceAnswer } from '../appOpenPlace';
import { setRenderCapture } from '../renderCapture';

const dispatch = () => createAppDispatch({ appId: 'com.test.app', allowed: ['nexus.open'] });

describe('parseOpenPlaceAnswer', () => {
  it('reads the place and params the service kept', () => {
    expect(parseOpenPlaceAnswer({ ok: true, result: { ok: true, place: 'monitoring', with: { range: '7d', n: 1 } } })).toEqual({ place: 'monitoring', params: { range: '7d' } });
  });

  it('refuses a refusal, a null and a malformed answer', () => {
    expect(parseOpenPlaceAnswer({ ok: true, result: { ok: false, message: 'unknown place' } })).toBeNull();
    expect(parseOpenPlaceAnswer(null)).toBeNull();
    expect(parseOpenPlaceAnswer({ ok: false, error: 'x' })).toBeNull();
  });
});

describe('a nexus.open dispatch', () => {
  beforeEach(() => { postService.mockReset(); });
  afterEach(() => { setRenderCapture(null); });

  it('asks the host to open what the service kept, and returns the service answer', async () => {
    const answer = { ok: true, result: { ok: true, place: 'cooling', with: { fan: 'f1' } } };
    postService.mockResolvedValue(answer);
    const seen = vi.fn();
    const off = onOpenPlace(seen);

    expect(await dispatch()('nexus.open', { place: 'cooling', with: { fan: 'f1', x: 1 } })).toEqual(answer);
    expect(seen).toHaveBeenCalledWith({ place: 'cooling', params: { fan: 'f1' } });
    off();
  });

  it('opens nothing when the service refuses', async () => {
    postService.mockResolvedValue({ ok: true, result: { ok: false, message: 'unknown place' } });
    const seen = vi.fn();
    const off = onOpenPlace(seen);

    await dispatch()('nexus.open', { place: 'nowhere' });
    expect(seen).not.toHaveBeenCalled();
    off();
  });
});
