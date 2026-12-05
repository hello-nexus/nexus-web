import { beforeEach, describe, expect, it, vi } from 'vitest';

const downloadSupportBundle = vi.fn();
const postService = vi.fn();
vi.mock('../../api/diagnostics', () => ({ downloadSupportBundle: () => downloadSupportBundle() }));
vi.mock('../../api/service', () => ({ postService: (...a: unknown[]) => postService(...a) }));

import { createAppDispatch, _resetSupportBundleGatesForTests, _resetDispatchLanesForTests, LIVE_STEP_INTERVAL_MS, LANE_SEND_TIMEOUT_MS } from '../appDispatch';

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
    _resetDispatchLanesForTests();
    vi.useRealTimers();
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

describe('createAppDispatch pacing and lanes', () => {
  beforeEach(() => {
    postService.mockReset();
    _resetDispatchLanesForTests();
    vi.useFakeTimers();
  });

  it('commits after a 2 s drag at 120 Hz against a limiter that counts every call in one bucket', async () => {
    // The service limits an app's calls per fixed window, polls included; this mock counts every call in one bucket,
    // which is stricter than the service, where drag steps have a bucket of their own.
    let windowStart = Date.now();
    let used = 0;
    const sent: { value: number; live: boolean }[] = [];
    postService.mockImplementation(async (_path: string, body: { action: string; args: { value?: number; live?: boolean } }) => {
      if (Date.now() - windowStart >= 1000) { windowStart = Date.now(); used = 0; }
      if (++used > 20) return null; // 429 reaches the caller as null
      if (body.action === 'displays.setBrightness') sent.push({ value: body.args.value as number, live: body.args.live === true });
      return { ok: true, result: { status: 'applied' } };
    });
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [] });

    for (let i = 0; i < 240; i++) {
      void dispatch('displays.setBrightness', { id: 'panel:1', value: i % 100, live: true });
      if (i % 60 === 0) void dispatch('displays.list');
      await vi.advanceTimersByTimeAsync(1000 / 120);
    }
    const commit = await dispatch('displays.setBrightness', { id: 'panel:1', value: 30 });

    expect(commit).toEqual({ ok: true, result: { status: 'applied' } });
    expect(sent[sent.length - 1]).toEqual({ value: 30, live: false });
    const steps = sent.filter((c) => c.live).length;
    expect(steps).toBeLessThanOrEqual(Math.ceil(2000 / LIVE_STEP_INTERVAL_MS) + 1);
    expect(steps).toBeGreaterThan(10);
  });

  it('keeps the order across a rebuilt dispatcher', async () => {
    let release!: (v: unknown) => void;
    postService.mockReturnValueOnce(new Promise((r) => { release = r; })).mockResolvedValue({ ok: true });
    const before = createAppDispatch({ appId: 'a.b', allowed: [] });
    const after = createAppDispatch({ appId: 'a.b', allowed: [] });

    void before('displays.setBrightness', { id: 'panel:1', value: 20, live: true });
    const commit = after('displays.setBrightness', { id: 'panel:1', value: 25 });
    await vi.advanceTimersByTimeAsync(0);
    expect(postService).toHaveBeenCalledTimes(1);

    release({ ok: true });
    await commit;
    expect(postService.mock.calls.map((c) => (c[1] as { args: { value: number } }).args.value)).toEqual([20, 25]);
  });

  it('abandons a send that never answers so the commit still goes out', async () => {
    postService.mockImplementationOnce((_p: string, _b: unknown, signal: AbortSignal) => new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve(null));
    })).mockResolvedValue({ ok: true, result: { status: 'applied' } });
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [] });

    const stuck = dispatch('displays.setBrightness', { id: 'panel:1', value: 20, live: true });
    const stuckOutcome = stuck;
    const commit = dispatch('displays.setBrightness', { id: 'panel:1', value: 25 });
    await vi.advanceTimersByTimeAsync(LANE_SEND_TIMEOUT_MS + 1);

    expect(await stuckOutcome).toMatchObject({ ok: false, error: expect.stringMatching(/did not answer/) });
    expect(await commit).toEqual({ ok: true, result: { status: 'applied' } });
  });

  it('stamps each ordered call with this page load and its number among the target\'s calls', async () => {
    postService.mockResolvedValue({ ok: true });
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [] });

    await dispatch('displays.setBrightness', { id: 'panel:1', value: 20 });
    await dispatch('displays.setBrightness', { id: 'panel:1', value: 30 });
    await dispatch('displays.list');

    const bodies = postService.mock.calls.map((c) => c[1] as { epoch?: string; seq?: number });
    expect(bodies[1].seq).toBe(bodies[0].seq! + 1);
    expect(bodies[0].epoch).toBe(bodies[1].epoch);
    expect(bodies[2].seq).toBeUndefined();
  });

  it('settles a call whose transport throws as a failed result, not a rejection', async () => {
    postService.mockRejectedValue(new Error('boom'));
    const dispatch = createAppDispatch({ appId: 'a.b', allowed: [] });

    expect(await dispatch('displays.setBrightness', { id: 'panel:1', value: 20, live: true })).toEqual({ ok: false, error: 'boom' });
  });
});
