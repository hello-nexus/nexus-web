import { beforeEach, describe, expect, it, vi } from 'vitest';

const downloadSupportBundle = vi.fn();
const postService = vi.fn();
vi.mock('../../api/diagnostics', () => ({ downloadSupportBundle: () => downloadSupportBundle() }));
vi.mock('../../api/service', () => ({ postService: (...a: unknown[]) => postService(...a) }));

import { createAppDispatch, _resetSupportBundleGatesForTests } from '../appDispatch';

const ACTION = 'diagnostics.supportBundle';

describe('createAppDispatch', () => {
  beforeEach(() => {
    downloadSupportBundle.mockReset();
    postService.mockReset();
    _resetSupportBundleGatesForTests();
    vi.useRealTimers();
  });

  it('downloads the bundle for a granted support bundle action without calling the service', async () => {
    downloadSupportBundle.mockResolvedValue(true);
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [ACTION] });
    expect(await dispatch(ACTION)).toEqual({ ok: true, result: { saved: true } });
    expect(postService).not.toHaveBeenCalled();
  });

  it('reports failure and notifies when the download fails', async () => {
    downloadSupportBundle.mockResolvedValue(false);
    const onFail = vi.fn();
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [ACTION], onSupportBundleFailed: onFail });
    expect(await dispatch(ACTION)).toMatchObject({ ok: false });
    expect(onFail).toHaveBeenCalledTimes(1);
  });

  it('refuses the action when the manifest does not list it', async () => {
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [] });
    expect(await dispatch(ACTION)).toMatchObject({ ok: false });
    expect(downloadSupportBundle).not.toHaveBeenCalled();
  });

  it('forwards other actions to the service dispatch', async () => {
    postService.mockResolvedValue({ ok: true, result: 1 });
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: ['system.specs'] });
    await dispatch('system.specs', { x: 1 });
    expect(postService).toHaveBeenCalledWith('/apps-api/dispatch', { appId: 'a.b', action: 'system.specs', args: { x: 1 } });
  });

  it('shares one in-flight bundle between concurrent calls', async () => {
    let finish: (v: boolean) => void = () => {};
    downloadSupportBundle.mockReturnValue(new Promise<boolean>((r) => { finish = r; }));
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [ACTION] });
    const first = dispatch(ACTION);
    const second = dispatch(ACTION);
    finish(true);
    expect(await first).toEqual({ ok: true, result: { saved: true } });
    expect(await second).toEqual({ ok: true, result: { saved: true } });
    expect(downloadSupportBundle).toHaveBeenCalledTimes(1);
  });

  it('refuses quietly during the cooldown after a saved bundle, then allows another', async () => {
    vi.useFakeTimers();
    downloadSupportBundle.mockResolvedValue(true);
    const onFail = vi.fn();
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [ACTION], onSupportBundleFailed: onFail });
    await dispatch(ACTION);
    expect(await dispatch(ACTION)).toEqual({ ok: false, error: 'cooldown' });
    expect(downloadSupportBundle).toHaveBeenCalledTimes(1);
    expect(onFail).not.toHaveBeenCalled();
    vi.advanceTimersByTime(31_000);
    expect(await dispatch(ACTION)).toMatchObject({ ok: true });
    expect(downloadSupportBundle).toHaveBeenCalledTimes(2);
  });

  it('cools down briefly after a failed download without a second toast, then a retry runs', async () => {
    vi.useFakeTimers();
    downloadSupportBundle.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onFail = vi.fn();
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [ACTION], onSupportBundleFailed: onFail });
    expect(await dispatch(ACTION)).toMatchObject({ ok: false });
    expect(await dispatch(ACTION)).toEqual({ ok: false, error: 'cooldown' });
    expect(onFail).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(6_000);
    expect(await dispatch(ACTION)).toMatchObject({ ok: true });
  });

  it('gates each app on its own', async () => {
    downloadSupportBundle.mockResolvedValue(true);
    await createAppDispatch({ appId: 'a.b', allowed: [ACTION] })(ACTION);
    expect(await createAppDispatch({ appId: 'c.d', allowed: [ACTION] })(ACTION)).toMatchObject({ ok: true });
  });
});

describe('createAppDispatch drag ordering', () => {
  const deferred = () => {
    let resolve!: (v: unknown) => void;
    const promise = new Promise<unknown>((r) => { resolve = r; });
    return { promise, resolve };
  };
  const levels = () => postService.mock.calls.map((c) => (c[1] as { args: { value: number } }).args.value);

  beforeEach(() => {
    postService.mockReset();
  });

  it('does not send the commit until a step issued before it has been answered', async () => {
    const step = deferred();
    postService.mockReturnValueOnce(step.promise).mockResolvedValue({ ok: true, result: { status: 'applied' } });
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [] });

    const first = dispatch('displays.setBrightness', { id: 'panel:1', value: 20, live: true });
    const commit = dispatch('displays.setBrightness', { id: 'panel:1', value: 25, live: false });
    await Promise.resolve();
    expect(levels()).toEqual([20]);

    step.resolve({ ok: true, result: { status: 'applied' } });
    await first;
    await commit;
    expect(levels()).toEqual([20, 25]);
  });

  it('keeps only the newest queued step and drops steps the commit overtakes', async () => {
    const step = deferred();
    postService.mockReturnValueOnce(step.promise).mockResolvedValue({ ok: true, result: { status: 'applied' } });
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [] });

    const sent = dispatch('displays.setBrightness', { id: 'panel:1', value: 10, live: true });
    const replaced = dispatch('displays.setBrightness', { id: 'panel:1', value: 11, live: true });
    const newest = dispatch('displays.setBrightness', { id: 'panel:1', value: 12, live: true });
    const commit = dispatch('displays.setBrightness', { id: 'panel:1', value: 30 });
    step.resolve({ ok: true, result: { status: 'applied' } });

    await sent;
    expect(await replaced).toMatchObject({ result: { status: 'superseded' } });
    expect(await newest).toMatchObject({ result: { status: 'superseded' } });
    await commit;
    expect(levels()).toEqual([10, 30]);
  });

  it('orders per target and leaves calls without a drag flag alone', async () => {
    const step = deferred();
    postService.mockReturnValueOnce(step.promise).mockResolvedValue({ ok: true });
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [] });

    void dispatch('displays.setBrightness', { id: 'panel:1', value: 10, live: true });
    await dispatch('displays.setBrightness', { id: 'panel:2', value: 40, live: false });
    await dispatch('lighting.setBrightness', { value: 70 });
    expect(levels()).toEqual([10, 40, 70]);
    step.resolve({ ok: true });
  });
});
