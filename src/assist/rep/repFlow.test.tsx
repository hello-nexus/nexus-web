import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { AuthBackend } from '../../api/authBackend';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import { createRepApiClient, RepApiError, type AssistAuditEvent, type RepApiClient } from './repApi';
import { ClaimTab } from './ClaimTab';
import { AuditTab } from './AuditTab';
import { RepApp } from './RepApp';

const CONSOLE_ORIGIN = 'https://assist-console.test:18446';
const SESSION_ID = '550e8400-e29b-41d4-a716-446655440000';
const CONSOLE_KEY = 'A'.repeat(122);
const GRANT = { session_id: SESSION_ID, lease: 'lease-envelope' };
const claimRequest = {
  type: 'nexus-assist/claim-request',
  locator4: '4821',
  consoleKeySpkiDer: CONSOLE_KEY,
};

function withI18n(node: React.ReactElement) {
  return render(
    <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
      {node}
    </I18nProvider>,
  );
}

describe('one-code claim through the embedded console frame', () => {
  function makeApi(overrides: Partial<Record<keyof RepApiClient, unknown>> = {}) {
    return {
      claim: vi.fn().mockResolvedValue(GRANT),
      cancelClaimedSession: vi.fn().mockResolvedValue({ status: 'ended' }),
      ...overrides,
    } as unknown as RepApiClient & {
      claim: ReturnType<typeof vi.fn>;
      cancelClaimedSession: ReturnType<typeof vi.fn>;
    };
  }

  function renderClaim(api: RepApiClient) {
    const view = withI18n(<ClaimTab api={api} consoleOrigin={CONSOLE_ORIGIN} />);
    const frame = view.container.querySelector('iframe') as HTMLIFrameElement;
    return { ...view, frame, postToFrame: vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {}) };
  }

  function post(origin: string, source: unknown, data: unknown) {
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', { origin, source: source as MessageEventSource, data }),
      );
    });
  }

  it('shows only the console frame', () => {
    const { frame } = renderClaim(makeApi());
    expect(frame.getAttribute('src')).toBe(`${CONSOLE_ORIGIN}/`);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Connect to a customer')).toBeInTheDocument();
  });

  it('claims for the console key, hands the grant to the console origin, then cancel works', async () => {
    const api = makeApi();
    const { frame, postToFrame } = renderClaim(api);
    post(CONSOLE_ORIGIN, frame.contentWindow, claimRequest);

    await waitFor(() => {
      expect(postToFrame).toHaveBeenCalledWith({ type: 'nexus-assist/claim-granted', grant: GRANT }, CONSOLE_ORIGIN);
    });
    expect(api.claim).toHaveBeenCalledWith('4821', CONSOLE_KEY);

    // A second request is ignored while a session is claimed.
    post(CONSOLE_ORIGIN, frame.contentWindow, claimRequest);
    expect(api.claim).toHaveBeenCalledTimes(1);

    fireEvent.click(await screen.findByRole('button', { name: /Cancel claimed session/i }));
    await waitFor(() => {
      expect(api.cancelClaimedSession).toHaveBeenCalledWith(SESSION_ID);
    });
  });

  it('sends the account token to nexus-api only, never to the console origin', async () => {
    const token = 'account-token-7f3c';
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(GRANT), { status: 201 }));
    const api = createRepApiClient({
      baseUrl: 'https://api.hellonexus.com',
      fetchImpl: fetchMock,
      getToken: async () => token,
    });
    const { frame, postToFrame } = renderClaim(api);
    post(CONSOLE_ORIGIN, frame.contentWindow, claimRequest);
    await waitFor(() => expect(postToFrame).toHaveBeenCalled());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.hellonexus.com/assist/claims');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${token}`);
    expect(init?.credentials).toBe('omit');
    expect(JSON.parse(String(init?.body))).toEqual({ locator_4: '4821', console_key_spki_der: CONSOLE_KEY });

    expect(JSON.stringify(postToFrame.mock.calls)).not.toContain(token);
    for (const call of postToFrame.mock.calls) expect(call[1]).toBe(CONSOLE_ORIGIN);
    expect(frame.outerHTML).not.toContain(token);
  });

  it('ignores messages from the wrong origin, the wrong window, or with a wrong shape', async () => {
    const api = makeApi();
    const { frame } = renderClaim(api);
    const other = document.createElement('iframe');
    document.body.appendChild(other);

    post('https://evil.example', frame.contentWindow, claimRequest);
    post('https://assist.test:18445', frame.contentWindow, claimRequest);
    post(CONSOLE_ORIGIN, window, claimRequest);
    post(CONSOLE_ORIGIN, other.contentWindow, claimRequest);
    post(CONSOLE_ORIGIN, null, claimRequest);
    post(CONSOLE_ORIGIN, frame.contentWindow, { ...claimRequest, locator4: '48210' });
    post(CONSOLE_ORIGIN, frame.contentWindow, { ...claimRequest, secret6: '907315' });
    post(CONSOLE_ORIGIN, frame.contentWindow, { ...claimRequest, consoleKeySpkiDer: 'short' });
    post(CONSOLE_ORIGIN, frame.contentWindow, JSON.stringify(claimRequest));

    await act(async () => {});
    expect(api.claim).not.toHaveBeenCalled();
    other.remove();
  });

  it('shows a refused claim, reloads the frame and accepts the next code', async () => {
    const claim = vi.fn().mockRejectedValueOnce(new RepApiError(404, 'offer not found')).mockResolvedValue(GRANT);
    const { container, frame } = renderClaim(makeApi({ claim }));
    post(CONSOLE_ORIGIN, frame.contentWindow, claimRequest);
    expect(await screen.findByRole('alert')).toHaveTextContent('This code was not found or has expired. Ask the customer for a new code.');

    const reloaded = container.querySelector('iframe') as HTMLIFrameElement;
    expect(reloaded).not.toBe(frame);
    post(CONSOLE_ORIGIN, reloaded.contentWindow, claimRequest);
    await waitFor(() => expect(claim).toHaveBeenCalledTimes(2));
  });

  it('gives the frame the height its forms need, and the whole window during a session', () => {
    const { frame } = renderClaim(makeApi());
    const height = (value: number) => ({ type: 'nexus-assist/frame-height', height: value });
    post('https://evil.example', frame.contentWindow, height(900));
    expect(frame.style.height).toBe('');
    post(CONSOLE_ORIGIN, frame.contentWindow, height(143));
    expect(frame.style.height).toBe('143px');
    post(CONSOLE_ORIGIN, frame.contentWindow, { type: 'nexus-assist/frame-state', state: 'active' });
    expect(frame.style.height).toBe('');
  });

  it('releases the claim when the frame reports idle after a claim, even if it never went active', async () => {
    const api = makeApi();
    const frameState = (state: string) => ({ type: 'nexus-assist/frame-state', state });
    const { frame } = renderClaim(api);
    // Idle before any claim changes nothing.
    post(CONSOLE_ORIGIN, frame.contentWindow, frameState('idle'));
    post(CONSOLE_ORIGIN, frame.contentWindow, claimRequest);
    await screen.findByRole('button', { name: /Cancel claimed session/i });
    post(CONSOLE_ORIGIN, frame.contentWindow, frameState('busy'));
    expect(screen.getByRole('button', { name: /Cancel claimed session/i })).toBeInTheDocument();

    // Refused grant, handshake failure, Try again, or Start a new session: the frame reports idle.
    post(CONSOLE_ORIGIN, frame.contentWindow, frameState('idle'));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Cancel claimed session/i })).toBeNull();
    });

    post(CONSOLE_ORIGIN, frame.contentWindow, claimRequest);
    await waitFor(() => expect(api.claim).toHaveBeenCalledTimes(2));
  });

  describe('Web Lock that keeps the rep tab awake', () => {
    const released: string[] = [];
    const request = vi.fn((name: string, cb: () => Promise<void>) => cb().then(() => { released.push(name); }));
    const frameState = (state: string) => ({ type: 'nexus-assist/frame-state', state });

    beforeEach(() => {
      released.length = 0;
      request.mockClear();
      Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    });
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'locks');
    });

    it('is held from the claim until the frame reports the session over', async () => {
      const { frame } = renderClaim(makeApi());
      expect(request).not.toHaveBeenCalled();

      post(CONSOLE_ORIGIN, frame.contentWindow, claimRequest);
      await screen.findByRole('button', { name: /Cancel claimed session/i });
      post(CONSOLE_ORIGIN, frame.contentWindow, frameState('active'));
      expect(request).toHaveBeenCalledTimes(1);
      expect(released).toEqual([]);

      post(CONSOLE_ORIGIN, frame.contentWindow, frameState('idle'));
      await waitFor(() => expect(released).toEqual([request.mock.calls[0][0]]));
    });

    it('is released when the rep cancels the claim or leaves the page', async () => {
      const first = renderClaim(makeApi());
      post(CONSOLE_ORIGIN, first.frame.contentWindow, claimRequest);
      fireEvent.click(await screen.findByRole('button', { name: /Cancel claimed session/i }));
      await waitFor(() => expect(released).toHaveLength(1));
      first.unmount();

      const second = renderClaim(makeApi());
      post(CONSOLE_ORIGIN, second.frame.contentWindow, claimRequest);
      await screen.findByRole('button', { name: /Cancel claimed session/i });
      second.unmount();
      await waitFor(() => expect(released).toHaveLength(2));
      expect(new Set(released).size).toBe(2);
    });

    it('is never taken for a refused claim', async () => {
      const { frame } = renderClaim(makeApi({ claim: vi.fn().mockRejectedValue(new RepApiError(404, 'offer not found')) }));
      post(CONSOLE_ORIGIN, frame.contentWindow, claimRequest);
      await screen.findByRole('alert');
      expect(request).not.toHaveBeenCalled();
    });
  });
});

describe('RepApp', () => {
  const account = { accountId: 'acc-1', email: 'rep@ibp.test' };

  function makeAuth(signedIn: boolean) {
    let current = signedIn ? account : null;
    return {
      getAccount: vi.fn(async () => current),
      logout: vi.fn(async () => {
        current = null;
      }),
    } as unknown as AuthBackend;
  }

  it('asks for a sign-in, shows the brand once signed in, and signs out', async () => {
    const getMe = vi.fn(async () => ({
      accountId: 'acc-1',
      brandId: 'ibuypower',
      brandName: 'iBUYPOWER',
      seeAllSessions: false,
    }));
    const signedOut = withI18n(
      <RepApp authBackend={makeAuth(false)} apiClient={{ getMe } as unknown as RepApiClient} consoleOrigin={CONSOLE_ORIGIN} />,
    );
    expect(await screen.findByText(/Sign in with your Nexus account/i)).toBeInTheDocument();
    expect(getMe).not.toHaveBeenCalled();
    signedOut.unmount();

    const authBackend = makeAuth(true);
    withI18n(
      <RepApp authBackend={authBackend} apiClient={{ getMe } as unknown as RepApiClient} consoleOrigin={CONSOLE_ORIGIN} />,
    );
    expect(await screen.findByText('rep@ibp.test (iBUYPOWER)')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Claim' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sign out/i }));
    expect(await screen.findByText(/Sign in with your Nexus account/i)).toBeInTheDocument();
    expect(authBackend.logout).toHaveBeenCalled();
  });

  it('tells an account without access so and shows no tabs', async () => {
    const getMe = vi.fn().mockRejectedValue(new RepApiError(403, 'forbidden'));
    const { container } = withI18n(
      <RepApp authBackend={makeAuth(true)} apiClient={{ getMe } as unknown as RepApiClient} consoleOrigin={CONSOLE_ORIGIN} />,
    );
    expect(await screen.findByText('This account does not have Remote Assist access.')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
  });
});

describe('AuditTab', () => {
  it('lists the brand log', async () => {
    const events: AssistAuditEvent[] = [
      {
        seq: '1',
        brandId: 'ibuypower',
        eventType: 'session.claimed',
        actorAccountId: 'acc-1',
        targetId: SESSION_ID,
        createdAt: '2026-12-15T00:00:00Z',
      },
    ];
    withI18n(<AuditTab api={{ listAudit: vi.fn().mockResolvedValue(events) } as unknown as RepApiClient} />);
    expect(await screen.findByText('#1 session.claimed')).toBeInTheDocument();
    expect(screen.getByText('acc-1')).toBeInTheDocument();
    expect(screen.getByText(SESSION_ID)).toBeInTheDocument();
  });
});
