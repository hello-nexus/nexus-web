import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const postService = vi.fn();
vi.mock('../../api/diagnostics', () => ({ downloadSupportBundle: vi.fn() }));
vi.mock('../../api/service', () => ({ postService: (...a: unknown[]) => postService(...a) }));

import { createAppDispatch } from '../appDispatch';
import { _resetAppConfirmForTests, answerConfirm, currentConfirm, subscribeConfirm } from '../appConfirm';
import { setRenderCapture } from '../renderCapture';

const ALLOWED = ['system.power', 'system.sendText', 'system.shortcuts'];

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

function dispatchFor(allowed: readonly string[] = ALLOWED) {
  return createAppDispatch({ appId: 'com.test.app', appName: 'Test App', allowed });
}

describe('a dispatch that acts on the user machine', () => {
  beforeEach(() => { postService.mockReset(); });
  afterEach(() => { _resetAppConfirmForTests(); setRenderCapture(null); });

  it('waits for the user, asks the service for a token for that exact call, then sends it with the dispatch', async () => {
    subscribeConfirm(() => {});
    postService.mockImplementation(async (path: string) => {
      if (path === '/apps-api/confirm/check') return { ok: true };
      return path === '/apps-api/confirm' ? { ok: true, token: 'tok-1' } : { ok: true, result: { ok: true } };
    });

    const pending = dispatchFor()('system.power', { action: 'shutdown' });
    await flush();
    // Only the pre-check reached the service while the dialog is open.
    expect(postService.mock.calls.map((c) => c[0])).toEqual(['/apps-api/confirm/check']);
    expect(currentConfirm()).toMatchObject({ appId: 'com.test.app', appName: 'Test App', action: 'system.power', args: { action: 'shutdown' } });

    answerConfirm(true);
    expect(await pending).toEqual({ ok: true, result: { ok: true } });
    expect(postService.mock.calls.slice(1)).toEqual([
      ['/apps-api/confirm', { appId: 'com.test.app', action: 'system.power', args: { action: 'shutdown' } }],
      ['/apps-api/dispatch', { appId: 'com.test.app', action: 'system.power', args: { action: 'shutdown' }, confirmToken: 'tok-1' }],
    ]);
  });

  it('a no never mints a token or dispatches', async () => {
    subscribeConfirm(() => {});
    postService.mockResolvedValue({ ok: true });

    const pending = dispatchFor()('system.power', { action: 'shutdown' });
    await flush();
    answerConfirm(false);

    expect(await pending).toEqual({ ok: false, error: 'declined by the user' });
    expect(postService.mock.calls.map((c) => c[0])).toEqual(['/apps-api/confirm/check']);
  });

  it('with no dialog host mounted the call is refused without a token or a dispatch', async () => {
    postService.mockResolvedValue({ ok: true });
    expect(await dispatchFor()('system.power', { action: 'lock' })).toEqual({ ok: false, error: 'there is no Nexus window to confirm in' });
    expect(postService.mock.calls.map((c) => c[0])).toEqual(['/apps-api/confirm/check']);
  });

  it('answers null, like any refused dispatch, when the service will not issue the confirmation', async () => {
    subscribeConfirm(() => {});
    postService.mockImplementation(async (path: string) => (path === '/apps-api/confirm/check' ? { ok: true } : null));

    const pending = dispatchFor()('system.sendText', { text: 'hi' });
    await flush();
    answerConfirm(true);

    expect(await pending).toBeNull();
    expect(postService.mock.calls.map((c) => c[0])).toEqual(['/apps-api/confirm/check', '/apps-api/confirm']);
  });

  it('a call the service refuses at the check is never put to the user', async () => {
    subscribeConfirm(() => {});
    postService.mockResolvedValue(null);

    expect(await dispatchFor()('system.sendText', { text: 'a\u200Bb' })).toBeNull();

    expect(currentConfirm()).toBeUndefined();
    expect(postService).toHaveBeenCalledTimes(1);
  });

  it('an app the user allowed for good dispatches with no dialog and no token', async () => {
    subscribeConfirm(() => {});
    postService.mockImplementation(async (path: string) => (path === '/apps-api/confirm/check' ? { ok: true, standing: true } : { ok: true, result: { ok: true } }));

    expect(await dispatchFor()('system.sendText', { text: 'hi' })).toEqual({ ok: true, result: { ok: true } });

    expect(currentConfirm()).toBeUndefined();
    expect(postService.mock.calls[1]).toEqual(['/apps-api/dispatch', { appId: 'com.test.app', action: 'system.sendText', args: { text: 'hi' } }]);
  });

  it('a yes with always allow asks the service to remember it, only when the dialog offered it', async () => {
    subscribeConfirm(() => {});
    postService.mockImplementation(async (path: string) => {
      if (path === '/apps-api/confirm/check') return { ok: true, canRemember: true };
      return path === '/apps-api/confirm' ? { ok: true, token: 'tok-2' } : { ok: true, result: { ok: true } };
    });

    const pending = dispatchFor()('system.sendText', { text: 'hi' });
    await flush();
    expect(currentConfirm()?.rememberable).toBe(true);
    answerConfirm(true, true);
    await pending;

    expect(postService.mock.calls[1]).toEqual(['/apps-api/confirm', { appId: 'com.test.app', action: 'system.sendText', args: { text: 'hi' }, remember: true }]);
  });

  it('always allow is ignored when the service did not offer it', async () => {
    subscribeConfirm(() => {});
    postService.mockImplementation(async (path: string) => (path === '/apps-api/confirm/check' ? { ok: true } : { ok: true, token: 't' }));

    const pending = dispatchFor()('system.sendText', { text: 'hi' });
    await flush();
    answerConfirm(true, true);
    await pending;

    expect(postService.mock.calls[1]).toEqual(['/apps-api/confirm', { appId: 'com.test.app', action: 'system.sendText', args: { text: 'hi' } }]);
  });

  it('a standing grant is never consulted during a render capture', async () => {
    subscribeConfirm(() => {});
    setRenderCapture('capture-1');
    postService.mockResolvedValue({ ok: true, result: { preview: true } });

    await dispatchFor()('system.sendText', { text: 'hi' });

    expect(postService.mock.calls.map((c) => c[0])).toEqual(['/apps-api/dispatch']);
  });

  it('withdraws its open question when the widget goes away', async () => {
    subscribeConfirm(() => {});
    postService.mockResolvedValue({ ok: true });
    const dispatch = dispatchFor();

    const pending = dispatch('system.power', { action: 'lock' });
    await flush();
    expect(currentConfirm()).toBeDefined();
    dispatch.dispose();

    expect(await pending).toEqual({ ok: false, error: 'the app closed before the confirmation was answered' });
    expect(currentConfirm()).toBeUndefined();
  });

  it('never queues a question when the widget goes away while the service check is in flight', async () => {
    subscribeConfirm(() => {});
    let release!: (v: unknown) => void;
    postService.mockImplementation(() => new Promise((r) => { release = r; }));
    const dispatch = dispatchFor();

    const pending = dispatch('system.power', { action: 'lock' });
    await flush();
    dispatch.dispose();
    release({ ok: true });

    expect(await pending).toEqual({ ok: false, error: 'the app closed before the confirmation was answered' });
    expect(currentConfirm()).toBeUndefined();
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
