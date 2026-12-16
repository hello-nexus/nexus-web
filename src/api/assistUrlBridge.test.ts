import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASSIST_URL_ORIGIN, type AssistTransportLike } from './assistTransport';
import { installAssistUrlBridge } from './assistUrlBridge';

describe('installAssistUrlBridge', () => {
  let uninstall: (() => void) | null = null;
  afterEach(() => { uninstall?.(); uninstall = null; });

  it('routes sentinel-origin fetches through the session without credentials and leaves other URLs alone', async () => {
    const request = vi.fn(async () => new Response('ok', { status: 200 }));
    const nativeFetch = vi.fn(async () => new Response('native'));
    const original = window.fetch;
    window.fetch = nativeFetch as unknown as typeof fetch;
    uninstall = installAssistUrlBridge({ request } as unknown as AssistTransportLike);

    const res = await window.fetch(`${ASSIST_URL_ORIGIN}/profiles/x/export`, {
      method: 'POST',
      headers: { Authorization: 'Bearer secret', 'X-Test': '1' },
      body: 'payload',
    });
    expect(await res.text()).toBe('ok');
    expect(request).toHaveBeenCalledTimes(1);
    const arg = (request.mock.calls[0] as unknown[])[0] as { method: string; path: string; headers: Record<string, string>; body: Uint8Array };
    expect(arg.method).toBe('POST');
    expect(arg.path).toBe('/profiles/x/export');
    expect(arg.headers).toEqual({ 'x-test': '1' });
    expect(new TextDecoder().decode(arg.body)).toBe('payload');

    await window.fetch('/local-asset.json');
    expect(nativeFetch).toHaveBeenCalledTimes(1);

    uninstall();
    uninstall = null;
    window.fetch = original;
  });
});
