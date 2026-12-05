import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const postService = vi.fn();
vi.mock('../../api/diagnostics', () => ({ downloadSupportBundle: vi.fn() }));
vi.mock('../../api/service', () => ({ postService: (...a: unknown[]) => postService(...a) }));

import { createAppDispatch } from '../appDispatch';
import { _resetAppConfirmForTests, answerConfirm, currentConfirm, subscribeConfirm } from '../appConfirm';
import { setRenderCapture } from '../renderCapture';

const ALLOWED = ['system.power', 'system.sendText', 'system.shortcuts'];

function dispatchFor(allowed: readonly string[] = ALLOWED) {
  return createAppDispatch({ appId: 'com.test.app', appName: 'Test App', allowed });
}

describe('a dispatch that acts on the user machine', () => {
  beforeEach(() => { postService.mockReset(); });
  afterEach(() => { _resetAppConfirmForTests(); setRenderCapture(null); });

  it('waits for the user, asks the service for a token for that exact call, then sends it with the dispatch', async () => {
    subscribeConfirm(() => {});
    postService.mockImplementation(async (path: string) => (path === '/apps-api/confirm' ? { ok: true, token: 'tok-1' } : { ok: true, result: { ok: true } }));

    const pending = dispatchFor()('system.power', { action: 'shutdown' });
    await Promise.resolve();
    // Nothing reached the service while the dialog is open.
    expect(postService).not.toHaveBeenCalled();
    expect(currentConfirm()).toMatchObject({ appId: 'com.test.app', appName: 'Test App', action: 'system.power', args: { action: 'shutdown' } });

    answerConfirm(true);
    expect(await pending).toEqual({ ok: true, result: { ok: true } });
    expect(postService.mock.calls).toEqual([
      ['/apps-api/confirm', { appId: 'com.test.app', action: 'system.power', args: { action: 'shutdown' } }],
      ['/apps-api/dispatch', { appId: 'com.test.app', action: 'system.power', args: { action: 'shutdown' }, confirmToken: 'tok-1' }],
    ]);
  });

  it('a no never reaches the service', async () => {
    subscribeConfirm(() => {});

    const pending = dispatchFor()('system.power', { action: 'shutdown' });
    await Promise.resolve();
    answerConfirm(false);

    expect(await pending).toEqual({ ok: false, error: 'declined by the user' });
    expect(postService).not.toHaveBeenCalled();
  });

  it('with no dialog host mounted the call is refused without a request', async () => {
    expect(await dispatchFor()('system.power', { action: 'lock' })).toEqual({ ok: false, error: 'there is no Nexus window to confirm in' });
    expect(postService).not.toHaveBeenCalled();
  });

  it('answers null, like any refused dispatch, when the service will not issue the confirmation', async () => {
    subscribeConfirm(() => {});
    postService.mockResolvedValue(null);

    const pending = dispatchFor()('system.sendText', { text: 'hi' });
    await Promise.resolve();
    answerConfirm(true);

    expect(await pending).toBeNull();
    expect(postService).toHaveBeenCalledTimes(1);
  });

  it('an action the manifest does not list is refused before the user is asked', async () => {
    subscribeConfirm(() => {});

    expect(await dispatchFor([])('system.power', { action: 'lock' })).toMatchObject({ ok: false });
    expect(currentConfirm()).toBeUndefined();
    expect(postService).not.toHaveBeenCalled();
  });

  it('a widget render capture never asks and never asks for a token: the service answers it with a preview', async () => {
    subscribeConfirm(() => {});
    setRenderCapture('capture-1');
    postService.mockResolvedValue({ ok: true, result: { preview: true } });

    expect(await dispatchFor()('system.power', { action: 'shutdown' })).toEqual({ ok: true, result: { preview: true } });

    expect(currentConfirm()).toBeUndefined();
    expect(postService.mock.calls).toEqual([
      ['/apps-api/dispatch', { appId: 'com.test.app', action: 'system.power', args: { action: 'shutdown' }, renderCapture: 'capture-1' }],
    ]);
  });

  it('an action that needs no confirmation goes straight to the service, with no token', async () => {
    subscribeConfirm(() => {});
    postService.mockResolvedValue({ ok: true, result: { shortcuts: [] } });

    await dispatchFor()('system.shortcuts');

    expect(postService.mock.calls).toEqual([['/apps-api/dispatch', { appId: 'com.test.app', action: 'system.shortcuts', args: {} }]]);
    expect(currentConfirm()).toBeUndefined();
  });
});
