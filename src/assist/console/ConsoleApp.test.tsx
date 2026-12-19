import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import * as cryptoModule from '../crypto';
import { ascii, base64UrlToBytes, bytesToBase64Url, concatBytes, lv16, lv8, sha256, utf8 } from '../shared/encoding';
import type { ClaimGrant } from './consoleApi';
import { ConsoleApp, type ConsoleAppProps } from './ConsoleApp';
import { SupportSession, type SupportSessionDeps, type SupportSessionSnapshot } from './supportSession';
import type { CobrowseViewerProps } from '../viewer/CobrowseViewer';
import type { AssistConsoleHandoffContext } from './sessionHandoff';

vi.mock('../viewer/CobrowseViewer', () => ({
  CobrowseViewer: ({ transport, onEnd }: CobrowseViewerProps) => (
    <div data-testid="viewer-stub" data-session={transport.sessionId}>
      <button type="button" onClick={onEnd}>
        stub-end
      </button>
    </div>
  ),
}));

const REP_ORIGIN = 'https://assist.test:18445';
const SESSION_ID = '550e8400-e29b-41d4-a716-446655440000';

function envelope(payload: Record<string, unknown>): string {
  return bytesToBase64Url(
    concatBytes(lv8(ascii('api-1')), lv16(utf8(JSON.stringify(payload))), new Uint8Array(64).fill(7)),
  );
}

/** What nexus-api answers to the rep page's claim for this console key. */
async function makeGrant(consoleKeySpkiDer: string, overrides: Partial<ClaimGrant> = {}): Promise<ClaimGrant> {
  const now = Math.floor(Date.now() / 1000);
  const fp = Array.from(await sha256(base64UrlToBytes(consoleKeySpkiDer)), (b) => b.toString(16).padStart(2, '0')).join('');
  const shared = {
    v: 3,
    session_id: SESSION_ID,
    brand_id: 'ibuypower',
    rep_id: 'rep-1',
    device_key_fp: 'a'.repeat(64),
    console_key_fp: fp,
    iat: now,
    exp: now + 180,
  };
  const ridRest = bytesToBase64Url(new Uint8Array(16).fill(0xaa));
  const ridLive = bytesToBase64Url(new Uint8Array(16).fill(0xbb));
  return {
    rep_credential: envelope({
      ...shared,
      brand_name: 'iBUYPOWER',
      rep_display_name: 'Alex',
      web_commit: 'c'.repeat(40),
      auth_method: 'webauthn_passkey',
      auth_time: now,
    }),
    lease: envelope({
      ...shared,
      rid_rest: ridRest,
      rid_live: ridLive,
      max_bytes: 50_000_000,
      seq: 1,
      max_session_exp: now + 3600,
    }),
    session_id: SESSION_ID,
    brand_id: 'ibuypower',
    locator_4: '4821',
    device_key_fp: 'a'.repeat(64),
    console_key_fp: fp,
    rid_rest: ridRest,
    rid_live: ridLive,
    relay_url: 'wss://relay-assist.hellonexus.com/ws/support',
    web_commit: 'c'.repeat(40),
    reported_model: 'Y70 Touch',
    server_time: now,
    next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(0x44)),
    ...overrides,
  };
}

/** The console's own API: only the end-session routes are reached here. */
function makeConsoleFetch() {
  return vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith(`/assist/sessions/${SESSION_ID}/end/console/challenge`)) {
      return new Response(JSON.stringify({ end_challenge: bytesToBase64Url(new Uint8Array(32).fill(0x55)), expires_at: 1 }), { status: 200 });
    }
    if (url.endsWith(`/assist/sessions/${SESSION_ID}/end/console`)) {
      return new Response(JSON.stringify({ status: 'ended' }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  });
}

function makeParent() {
  return { postMessage: vi.fn() };
}

type Parent = ReturnType<typeof makeParent>;

function claimMessages(parent: Parent) {
  return parent.postMessage.mock.calls.filter(
    (c) => (c[0] as { type?: string }).type === 'nexus-assist/claim-request',
  );
}

async function deliver(parent: Parent, data: unknown, origin = REP_ORIGIN, source: unknown = parent) {
  await act(async () => {
    // jsdom accepts only real windows as a MessageEvent source, so it is set on the event itself.
    const event = new MessageEvent('message', { origin, data });
    Object.defineProperty(event, 'source', { value: source });
    window.dispatchEvent(event);
  });
}

async function grantClaim(parent: Parent, overrides: Partial<ClaimGrant> = {}) {
  await waitFor(() => expect(claimMessages(parent).length).toBeGreaterThan(0));
  const request = claimMessages(parent).at(-1)![0] as { consoleKeySpkiDer: string };
  const grant = await makeGrant(request.consoleKeySpkiDer, overrides);
  await deliver(parent, { type: 'nexus-assist/claim-granted', grant });
}

function renderConsole(props: Partial<ConsoleAppProps>) {
  return render(
    <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
      <ConsoleApp repOrigin={REP_ORIGIN} {...props} />
    </I18nProvider>,
  );
}

async function enterCode(code: string) {
  await waitFor(() => {
    expect(screen.getByTestId('console-code-field')).toBeInTheDocument();
  });
  fireEvent.input(screen.getByLabelText(/customer code/i), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: /^Connect$/i }));
}

describe('ConsoleApp one-code claim and failure paths', () => {
  let parentWin = makeParent();
  beforeEach(() => {
    parentWin = makeParent();
  });

  it('asks the rep page to claim, takes the grant, hands off the 6 secret digits, and ends the session', async () => {
    const fetchMock = makeConsoleFetch();
    let capturedHandoff: AssistConsoleHandoffContext | null = null;
    let capturedDigits = '';
    window.localStorage.clear();
    window.sessionStorage.clear();

    renderConsole({
      parentWindow: parentWin,
      fetchImpl: fetchMock,
      onReadyForTunnel: (ctx, digits) => {
        capturedHandoff = ctx;
        capturedDigits = digits;
      },
    });
    await enterCode('4821 907 315');

    expect(claimMessages(parentWin)).toHaveLength(1);
    const [claim, targetOrigin] = claimMessages(parentWin)[0];
    expect(targetOrigin).toBe(REP_ORIGIN);
    expect(claim).toEqual({
      type: 'nexus-assist/claim-request',
      locator4: '4821',
      consoleKeySpkiDer: expect.stringMatching(/^[A-Za-z0-9_-]{122}$/),
    });
    expect(JSON.stringify(parentWin.postMessage.mock.calls)).not.toContain('907315');
    expect(parentWin.postMessage).toHaveBeenCalledWith(
      { type: 'nexus-assist/frame-state', state: 'busy' },
      REP_ORIGIN,
    );
    expect(screen.queryByLabelText(/customer code/i)).toBeNull();

    await grantClaim(parentWin);
    await waitFor(() => expect(capturedDigits).toBe('907315'));
    expect(capturedHandoff!.sessionId).toBe(SESSION_ID);
    expect(screen.getByTestId('console-code-entry')).toHaveTextContent('iBUYPOWER');
    expect(screen.getByTestId('console-code-entry')).toHaveTextContent('Y70 Touch');

    fireEvent.click(screen.getByRole('button', { name: /End session/i }));
    await waitFor(() => {
      expect(screen.getByText(/The support session has been ended/i)).toBeInTheDocument();
    });

    // Neither the secret digits nor any account credential leaves with the console's own requests.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('907315');
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.credentials).toBe('omit');
      expect(new Headers(init?.headers).has('authorization')).toBe(false);
    }
    expect(window.location.href).not.toContain('907315');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('ignores a grant from another window or origin, or with extra fields', async () => {
    renderConsole({ parentWindow: parentWin, fetchImpl: makeConsoleFetch(), onReadyForTunnel: vi.fn() });
    await enterCode('4821907315');
    const request = claimMessages(parentWin)[0][0] as { consoleKeySpkiDer: string };
    const message = { type: 'nexus-assist/claim-granted', grant: await makeGrant(request.consoleKeySpkiDer) };

    await deliver(parentWin, message, 'https://evil.example');
    await deliver(parentWin, message, REP_ORIGIN, window);
    await deliver(parentWin, message, REP_ORIGIN, null);
    await deliver(parentWin, { ...message, token: 'x' });
    expect(screen.queryByTestId('console-code-entry')).toBeNull();

    await deliver(parentWin, message);
    expect(await screen.findByTestId('console-code-entry')).toBeInTheDocument();
  });

  it('refuses a grant for another console key and offers a new try', async () => {
    renderConsole({ parentWindow: parentWin, fetchImpl: makeConsoleFetch(), onReadyForTunnel: vi.fn() });
    await enterCode('4821907315');
    await grantClaim(parentWin, { console_key_fp: 'd'.repeat(64) });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByTestId('console-code-entry')).toBeNull();

    const firstKey = (claimMessages(parentWin)[0][0] as { consoleKeySpkiDer: string }).consoleKeySpkiDer;
    fireEvent.click(screen.getByRole('button', { name: /Try again/i }));
    await enterCode('4821907315');
    const secondKey = (claimMessages(parentWin)[1][0] as { consoleKeySpkiDer: string }).consoleKeySpkiDer;
    expect(secondKey).not.toBe(firstKey);
  });

  it('fails closed when X25519 is unsupported', async () => {
    const probeSpy = vi.spyOn(cryptoModule, 'probeX25519Support').mockResolvedValueOnce(false);
    renderConsole({ parentWindow: parentWin, fetchImpl: vi.fn<typeof fetch>() });
    await waitFor(() => {
      expect(screen.getByText(/Unsupported browser/i)).toBeInTheDocument();
    });
    probeSpy.mockRestore();
  });

  it('shows the live view on ACTIVE_CONNECTED and removes it on the end button, ENDED, and pagehide', async () => {
    const scenarios: Array<'endButton' | 'sessionEnded' | 'pagehide'> = ['endButton', 'sessionEnded', 'pagehide'];

    for (const scenario of scenarios) {
      let capturedDeps: SupportSessionDeps | null = null;

      const startSpy = vi
        .spyOn(SupportSession.prototype, 'startHandshake')
        .mockImplementation(function (this: SupportSession) {
          const self = this as unknown as { deps: SupportSessionDeps; serviceVersion: string };
          self.serviceVersion = '2.9.1';
          capturedDeps = self.deps;
          const activeSnap: SupportSessionSnapshot = {
            ...this.getSnapshot(),
            state: 'ACTIVE_CONNECTED',
            serviceVersion: '2.9.1',
          };
          capturedDeps.onStateChange?.(activeSnap);
          capturedDeps.onActive?.(this.getTransport());
        });
      const endSpy = vi
        .spyOn(SupportSession.prototype, 'endSession')
        .mockResolvedValue(undefined);

      const view = renderConsole({ parentWindow: parentWin, fetchImpl: makeConsoleFetch() });

      await enterCode('4821 907 315');
      await grantClaim(parentWin);

      await waitFor(() => expect(screen.getByTestId('viewer-stub')).toBeInTheDocument(), { timeout: 4000 });
      // The rep page is told to give the frame the whole window, addressed to the rep origin only.
      await waitFor(() => {
        expect(parentWin.postMessage).toHaveBeenCalledWith(
          { type: 'nexus-assist/frame-state', state: 'active' },
          REP_ORIGIN,
        );
      });

      if (scenario === 'endButton') {
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'stub-end' }));
        });
        expect(endSpy).toHaveBeenCalled();
      } else if (scenario === 'sessionEnded') {
        await act(async () => {
          capturedDeps!.onStateChange?.({
            state: 'ENDED',
            epoch: 1,
            consoleAttempts: 1,
            leaseSeq: 1,
            maxSessionExp: 0,
            serviceVersion: '2.9.1',
            endReason: 'host_end',
            lastError: null,
          });
        });
      } else {
        await act(async () => {
          window.dispatchEvent(new Event('pagehide'));
        });
        // Closing the rep tab asks the session to end, so the customer sees the rep leave.
        expect(endSpy).toHaveBeenCalledWith('rep_end');
      }

      if (scenario !== 'pagehide') {
        await waitFor(() => expect(screen.queryByTestId('viewer-stub')).not.toBeInTheDocument());
      }

      view.unmount();
      startSpy.mockRestore();
      endSpy.mockRestore();
    }
  });

  it('shows what happened on the session-ended screen and copies it', async () => {
    let capturedDeps: SupportSessionDeps | null = null;
    const startSpy = vi
      .spyOn(SupportSession.prototype, 'startHandshake')
      .mockImplementation(function (this: SupportSession) {
        capturedDeps = (this as unknown as { deps: SupportSessionDeps }).deps;
        capturedDeps.onStateChange?.({ ...this.getSnapshot(), state: 'ACTIVE_CONNECTED' });
        capturedDeps.onActive?.(this.getTransport());
      });
    const trailSpy = vi
      .spyOn(SupportSession.prototype, 'describeTrail')
      .mockImplementation((header = []) => [...header, '17:36:40.000 UTC page_frozen'].join('\n'));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      const view = renderConsole({ parentWindow: parentWin, fetchImpl: makeConsoleFetch() });
      await enterCode('4821 907 315');
      await grantClaim(parentWin);
      await waitFor(() => expect(screen.getByTestId('viewer-stub')).toBeInTheDocument(), { timeout: 4000 });

      await act(async () => {
        capturedDeps!.onStateChange?.({
          state: 'ENDED',
          epoch: 1,
          consoleAttempts: 1,
          leaseSeq: 1,
          maxSessionExp: 0,
          serviceVersion: '',
          endReason: 'local_error',
          lastError: 'Host ended session: local_error',
        });
      });

      const details = await screen.findByTestId('console-session-details');
      expect(details).toHaveTextContent('Session details');
      expect(details).not.toHaveTextContent('page_frozen');
      fireEvent.click(screen.getByRole('button', { name: /Session details/ }));
      expect(details).toHaveTextContent('page_frozen');

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
      });
      expect(writeText).toHaveBeenCalledWith(`browser ${navigator.userAgent}\n17:36:40.000 UTC page_frozen`);
      expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

      view.unmount();
    } finally {
      startSpy.mockRestore();
      trailSpy.mockRestore();
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('rejects a malformed customer code without posting anything to the rep page', async () => {
    renderConsole({ parentWindow: parentWin, fetchImpl: makeConsoleFetch() });
    await enterCode('4821 907');
    expect(screen.getByRole('alert')).toHaveTextContent(/10-digit code/i);
    expect(claimMessages(parentWin)).toHaveLength(0);
  });

  it('does nothing when it is not framed, or when no rep origin can be determined', async () => {
    const noFetch = vi.fn<typeof fetch>();
    const unframed = renderConsole({ parentWindow: null, fetchImpl: noFetch });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Open Remote Assist/i);
    });
    unframed.unmount();

    // jsdom's own origin is plain http on localhost: nothing can be derived, so fail closed.
    renderConsole({ parentWindow: parentWin, repOrigin: undefined, fetchImpl: noFetch });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Open Remote Assist/i);
    });
    expect(noFetch).not.toHaveBeenCalled();
    expect(parentWin.postMessage).not.toHaveBeenCalled();
  });
});
