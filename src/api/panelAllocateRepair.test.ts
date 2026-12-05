// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A panel whose storage outlived its host's token (a dual-boot PC, a second
// PC, a data reset) allocates with a dead token. Allocation must re-pair once
// on 401, like every other authenticated call, instead of failing the panel.

const authState = { token: 'stale-token', repaired: 'fresh-token' };
const handleUnauthorizedMock = vi.fn(async () => authState.repaired);

vi.mock('./service', () => ({
  isTunnelActive: () => false,
  isRemoteOrigin: false,
  isForceLanMode: () => false,
  isLocalhostUnreachable: () => false,
  loopbackFetchInit: {},
  relayRequestWithStatus: vi.fn(),
  RELAY_BOOT_TIMEOUT_MS: 6000,
  resolveHttp: (path: string) => `http://127.0.0.1:9400${path}`,
  fetchService: vi.fn(),
  postService: vi.fn(),
  deleteService: vi.fn(),
}));

vi.mock('./auth', () => ({
  getToken: vi.fn(async () => authState.token),
  handleUnauthorized: () => handleUnauthorizedMock(),
}));

import { allocatePanelDeviceWithStatus } from './panel';

const bearerOf = (call: unknown[]) =>
  ((call[1] as RequestInit).headers as Record<string, string>).Authorization;

beforeEach(() => {
  authState.token = 'stale-token';
  authState.repaired = 'fresh-token';
  handleUnauthorizedMock.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('allocatePanelDeviceWithStatus on a stale token', () => {
  it('re-pairs once on 401 and retries with the fresh token', async () => {
    const directFetch = vi.fn(async (_url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth === 'Bearer fresh-token'
        ? new Response(JSON.stringify({ id: 'host-record' }), { status: 200 })
        : new Response('', { status: 401 });
    });
    vi.stubGlobal('fetch', directFetch);

    const result = await allocatePanelDeviceWithStatus({ surface: 'q60' });

    expect(result).toEqual({ ok: true, record: { id: 'host-record' } });
    expect(handleUnauthorizedMock).toHaveBeenCalledTimes(1);
    expect(directFetch).toHaveBeenCalledTimes(2);
    expect(bearerOf(directFetch.mock.calls[0])).toBe('Bearer stale-token');
    expect(bearerOf(directFetch.mock.calls[1])).toBe('Bearer fresh-token');
  });

  it('retries only once when the fresh token is refused too', async () => {
    const directFetch = vi.fn(async () => new Response('', { status: 401 }));
    vi.stubGlobal('fetch', directFetch);

    const result = await allocatePanelDeviceWithStatus({ surface: 'q60' });

    expect(result).toEqual({ ok: false, status: 401 });
    expect(handleUnauthorizedMock).toHaveBeenCalledTimes(1);
    expect(directFetch).toHaveBeenCalledTimes(2);
  });

  it('does not retry when re-pairing yields no token', async () => {
    authState.repaired = '';
    const directFetch = vi.fn(async () => new Response('', { status: 401 }));
    vi.stubGlobal('fetch', directFetch);

    const result = await allocatePanelDeviceWithStatus({ surface: 'q60' });

    expect(result).toEqual({ ok: false, status: 401 });
    expect(directFetch).toHaveBeenCalledTimes(1);
  });

  it('does not re-pair on a non-401 failure', async () => {
    const directFetch = vi.fn(async () => new Response('', { status: 403 }));
    vi.stubGlobal('fetch', directFetch);

    const result = await allocatePanelDeviceWithStatus({ surface: 'q60' });

    expect(result).toEqual({ ok: false, status: 403 });
    expect(handleUnauthorizedMock).not.toHaveBeenCalled();
    expect(directFetch).toHaveBeenCalledTimes(1);
  });
});
