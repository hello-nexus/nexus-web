import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const postService = vi.fn();
vi.mock('../../api/diagnostics', () => ({ downloadSupportBundle: vi.fn() }));
vi.mock('../../api/service', () => ({ postService: (...a: unknown[]) => postService(...a) }));

import { createAppDispatch } from '../appDispatch';
import { onOpenPlace, parseOpenPlaceAnswer } from '../appOpenPlace';
import { setRenderCapture } from '../renderCapture';

const ctx = { sinceGestureMs: 100 };
const dispatch = (extra: { unattached?: boolean } = {}) => createAppDispatch({ appId: 'com.test.app', allowed: ['nexus.open'], ...extra });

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

    expect(await dispatch()('nexus.open', { place: 'cooling', with: { fan: 'f1', x: 1 } }, ctx)).toEqual(answer);
    expect(seen).toHaveBeenCalledWith({ place: 'cooling', params: { fan: 'f1' } });
    off();
  });

  it('opens nothing when the service refuses', async () => {
    postService.mockResolvedValue({ ok: true, result: { ok: false, message: 'unknown place' } });
    const seen = vi.fn();
    const off = onOpenPlace(seen);

    await dispatch()('nexus.open', { place: 'nowhere' }, ctx);
    expect(seen).not.toHaveBeenCalled();
    off();
  });

  it('refuses when the user last acted on the app too long ago, or never, before the service is asked', async () => {
    const seen = vi.fn();
    const off = onOpenPlace(seen);

    expect(await dispatch()('nexus.open', { place: 'cooling' }, { sinceGestureMs: 6_000 })).toMatchObject({ ok: false });
    expect(await dispatch()('nexus.open', { place: 'cooling' }, { sinceGestureMs: Number.POSITIVE_INFINITY })).toMatchObject({ ok: false });
    expect(await dispatch()('nexus.open', { place: 'cooling' })).toMatchObject({ ok: false });
    expect(postService).not.toHaveBeenCalled();
    expect(seen).not.toHaveBeenCalled();
    off();
  });

  it('refuses from a preview and from a disposed widget', async () => {
    expect(await dispatch({ unattached: true })('nexus.open', { place: 'cooling' }, ctx)).toMatchObject({ ok: false });
    const gone = dispatch();
    gone.dispose();
    expect(await gone('nexus.open', { place: 'cooling' }, ctx)).toMatchObject({ ok: false });
    expect(postService).not.toHaveBeenCalled();
  });

  it('does not navigate when the widget is disposed while the service answers', async () => {
    postService.mockResolvedValue({ ok: true, result: { ok: true, place: 'cooling' } });
    const seen = vi.fn();
    const off = onOpenPlace(seen);
    const d = dispatch();
    const pending = d('nexus.open', { place: 'cooling' }, ctx);
    d.dispose();
    await pending;
    expect(seen).not.toHaveBeenCalled();
    off();
  });

  it('says so when no Nexus window can open it', async () => {
    postService.mockResolvedValue({ ok: true, result: { ok: true, place: 'cooling' } });

    expect(await dispatch()('nexus.open', { place: 'cooling' }, ctx)).toEqual({ ok: true, result: { ok: false, message: 'there is no Nexus window to open it in' } });
  });
});
