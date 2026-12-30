import { beforeEach, describe, expect, it, vi } from 'vitest';

const authFetchWithStatus = vi.fn();
vi.mock('./service', () => ({ authFetchWithStatus: (...a: unknown[]) => authFetchWithStatus(...a) }));

import { setPcClipboardText } from './clipboardHistory';

describe('setPcClipboardText', () => {
  beforeEach(() => authFetchWithStatus.mockReset());

  it('posts the text to the local clipboard route', async () => {
    authFetchWithStatus.mockResolvedValue({ response: new Response('{"error":false,"msg":"Ok"}', { status: 200 }), status: 200 });
    expect(await setPcClipboardText('1200')).toBe(true);
    expect(authFetchWithStatus).toHaveBeenCalledWith('/clipboard/text', { method: 'POST', body: { text: '1200' } });
  });

  it.each([
    ['a LAN or phone caller', new Response(null, { status: 404 })],
    ['an unavailable clipboard', new Response('{"error":true,"msg":"clipboard unavailable"}', { status: 503 })],
    ['no answer', null],
  ])('is false for %s', async (_, response) => {
    authFetchWithStatus.mockResolvedValue({ response, status: response?.status ?? 0 });
    expect(await setPcClipboardText('1200')).toBe(false);
  });
});
