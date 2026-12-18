// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import { ROOT_ID, NODE_TYPE_ELEMENT, MUTATION_TYPE_INSERT_CHILD } from '@remote-dom/core';
import { UI_ELEMENTS } from '../contract/elements';
import { SdkAppIdContext } from '../appIdContext';
import { SupportAssistProvider } from '../supportAssistContext';
import { SupportAssistHost, setTrustedEventVerifierForTest } from '../ui/SupportAssistHost';
import { isAssistDialogOpen } from '../assistDialogLock';
import { Layer } from '../ui/LayerStage';
import { CardHost } from '../ui/richComponents';
import { RemoteTree } from '../RemoteTree';
import * as serviceApi from '../../api/service';
import en from '../../locales/en.json';

vi.mock('../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, string | number>) => {
      let text = (en as Record<string, string>)[key] ?? key;
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          text = text.replaceAll(`{${k}}`, String(v));
        }
      }
      return text;
    },
  }),
}));

const APP_ID = 'com.ibuypower.control';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Marks synthetic clicks from `trustedClick` as trusted in jsdom (where MouseEvent.isTrusted is non-configurable). */
const TRUSTED_EVENTS = new WeakSet<Event>();

/** Dispatches a click marked trusted via the test seam; plain `fireEvent.click` stays untrusted to verify L1 rejection. */
function trustedClick(el: Element, opts: { detail?: number } = {}): void {
  const detail = opts.detail ?? 1;
  if (detail > 0) {
    fireEvent.pointerDown(el);
  }
  const ev = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    detail,
  });
  TRUSTED_EVENTS.add(ev);
  fireEvent(el, ev);
}

/** Clicks the code button with a trusted click and flushes the offer request. */
async function clickCodeButton(label = 'Get a support code'): Promise<void> {
  await act(async () => {
    trustedClick(screen.getByRole('button', { name: label }));
    await vi.advanceTimersByTimeAsync(0);
  });
}

function renderHost(opts: {
  appId?: string | undefined;
  declared?: boolean;
  surface?: 'cell' | 'page' | 'immersive';
  preview?: boolean;
  onStateChange?: (state: unknown) => void;
  extraProps?: Record<string, unknown>;
} = {}) {
  const appId = 'appId' in opts ? opts.appId : APP_ID;
  const {
    declared = true,
    surface = 'page',
    preview = false,
    onStateChange,
    extraProps = {},
  } = opts;
  return render(
    <div data-sandbox-root="true">
      <SdkAppIdContext.Provider value={appId}>
        <SupportAssistProvider declared={declared} surface={surface} preview={preview}>
          <SupportAssistHost
            {...extraProps}
            __events={onStateChange ? { statechange: onStateChange } : undefined}
          />
        </SupportAssistProvider>
      </SdkAppIdContext.Provider>
    </div>,
  );
}

describe('ui-support-assist contract and host renderer', () => {
  const authFetchSpy = vi.spyOn(serviceApi, 'authFetchWithStatus');

  beforeEach(() => {
    vi.clearAllMocks();
    serviceApi.setActiveTransport(null);
    setTrustedEventVerifierForTest((e) => e.isTrusted === true || TRUSTED_EVENTS.has(e.nativeEvent));
    authFetchSpy.mockResolvedValue({ response: jsonResponse({ ok: false }, 404), status: 404 });
  });

  afterEach(() => {
    setTrustedEventVerifierForTest(null);
    serviceApi.setActiveTransport(null);
    vi.useRealTimers();
  });

  it('contract exposes zero properties and only the coarse statechange event', () => {
    const spec = UI_ELEMENTS['ui-support-assist'];
    expect(spec.properties).toEqual([]);
    expect(spec.events).toEqual(['statechange']);
  });

  it('renders nothing and makes zero service calls when undeclared, non-page, preview, or tunnel active', () => {
    const cases = [
      { declared: false },
      { surface: 'cell' as const },
      { surface: 'immersive' as const },
      { preview: true },
      { appId: undefined },
    ];
    for (const c of cases) {
      const { container, unmount } = renderHost(c);
      expect(container.querySelector('[data-testid="support-assist-host"]')).toBeNull();
      unmount();
    }
    expect(authFetchSpy).not.toHaveBeenCalled();

    serviceApi.setActiveTransport('relay');
    const { container: c2, unmount: u2 } = renderHost();
    expect(c2.querySelector('[data-testid="support-assist-host"]')).toBeNull();
    u2();

    expect(authFetchSpy).not.toHaveBeenCalled();
  });

  it('renders nothing when service reports ineligible or unprovisioned (404)', async () => {
    const { container, unmount } = renderHost();
    await waitFor(() => expect(authFetchSpy).toHaveBeenCalledTimes(1));
    expect(container.querySelector('[data-testid="support-assist-host"]')).toBeNull();
    unmount();

    for (const ineligible of [
      { appId: APP_ID, marketplaceVerified: false, declaresSupportAssist: true, approved: false, availability: 'unknown' },
      { appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: false, approved: false, availability: 'unknown' },
      { appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: false, availability: 'not_offered' },
      { appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, availability: 'not_offered' },
      { appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, availability: 'available', pcEligible: false },
    ]) {
      authFetchSpy.mockResolvedValueOnce({ response: jsonResponse(ineligible), status: 200 });
      const r = renderHost();
      await waitFor(() => expect(authFetchSpy).toHaveBeenCalled());
      expect(r.container.querySelector('[data-testid="support-assist-host"]')).toBeNull();
      r.unmount();
    }
  });

  it('refuses to render inside ui-layer or interactive ui-card', () => {
    authFetchSpy.mockResolvedValue({
      response: jsonResponse({
        appId: APP_ID,
        marketplaceVerified: true,
        declaresSupportAssist: true,
        approved: false,
        availability: 'unknown',
        brandName: 'iBUYPOWER',
      }),
      status: 200,
    });

    const rLayer = render(
      <div data-sandbox-root="true">
        <SdkAppIdContext.Provider value={APP_ID}>
          <SupportAssistProvider declared surface="page" preview={false}>
            <Layer interactive>
              <SupportAssistHost />
            </Layer>
          </SupportAssistProvider>
        </SdkAppIdContext.Provider>
      </div>,
    );
    expect(rLayer.container.querySelector('[data-testid="support-assist-host"]')).toBeNull();
    expect(authFetchSpy).not.toHaveBeenCalled();
    rLayer.unmount();

    const rCard = render(
      <div data-sandbox-root="true">
        <SdkAppIdContext.Provider value={APP_ID}>
          <SupportAssistProvider declared surface="page" preview={false}>
            <CardHost interactive __events={{ press: vi.fn() }}>
              <SupportAssistHost />
            </CardHost>
          </SupportAssistProvider>
        </SdkAppIdContext.Provider>
      </div>,
    );
    expect(rCard.container.querySelector('[data-testid="support-assist-host"]')).toBeNull();
    expect(authFetchSpy).not.toHaveBeenCalled();
    rCard.unmount();
  });

  it('M1: does not leak the global assist dialog lock if dialog.showModal() throws', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const origShowModal = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function throwingShowModal() {
      throw new DOMException('InvalidStateError', 'InvalidStateError');
    };
    try {
      authFetchSpy.mockResolvedValue({
        response: jsonResponse({
          appId: APP_ID,
          marketplaceVerified: true,
          declaresSupportAssist: true,
          approved: true,
          availability: 'unknown',
          brandName: 'iBUYPOWER',
        }),
        status: 200,
      });

      renderHost();
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(isAssistDialogOpen()).toBe(false);

      expect(() => {
        trustedClick(screen.getByRole('button', { name: 'Turn off remote support' }));
      }).toThrow();
      expect(isAssistDialogOpen()).toBe(false);
    } finally {
      HTMLDialogElement.prototype.showModal = origShowModal;
      consoleErrorSpy.mockRestore();
    }
  });

  it('M1: stops click and pointer event propagation to ancestor elements', async () => {
    authFetchSpy.mockResolvedValue({
      response: jsonResponse({
        appId: APP_ID,
        marketplaceVerified: true,
        declaresSupportAssist: true,
        approved: false,
        availability: 'unknown',
        brandName: 'iBUYPOWER',
      }),
      status: 200,
    });

    const ancestorClick = vi.fn();
    const ancestorPointerDown = vi.fn();

    render(
      <div data-sandbox-root="true" onClick={ancestorClick} onPointerDown={ancestorPointerDown}>
        <SdkAppIdContext.Provider value={APP_ID}>
          <SupportAssistProvider declared surface="page" preview={false}>
            <SupportAssistHost />
          </SupportAssistProvider>
        </SdkAppIdContext.Provider>
      </div>,
    );

    const btn = await screen.findByRole('button', { name: 'Get a support code' });
    fireEvent.pointerDown(btn);
    trustedClick(btn);
    expect(ancestorPointerDown).not.toHaveBeenCalled();
    expect(ancestorClick).not.toHaveBeenCalled();
  });

  it('first-use consent screen makes zero offer/status calls before the user clicks, approves once then opens offer, and emits only coarse state', async () => {
    vi.useFakeTimers();
    const events: unknown[] = [];
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: false,
            availability: 'unknown',
            brandName: 'iBUYPOWER',
          }),
          status: 200,
        };
      }
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/approve` && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: true }), status: 200 };
      }
      if (path === '/assist/offers' && opts?.method === 'POST') {
        return {
          response: jsonResponse({
            ok: true,
            localSessionId: '00000000-0000-4000-8000-000000000001',
            sessionId: 'sess-1',
            brandId: 'ibuypower',
            brandName: 'iBUYPOWER',
            locator4: '1234',
            displayCode: '1234 567 890',
            offerTtlSeconds: 600,
            offerRemainingSeconds: 600,
          }),
          status: 200,
        };
      }
      return { response: jsonResponse({ state: 'offer_open', displayCode: '1234 567 890', offerRemainingSeconds: 599, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
    });

    renderHost({ onStateChange: (s) => events.push(s), extraProps: { autoStart: true, brandName: 'EvilCorp' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(screen.getByText('Get help from iBUYPOWER')).toBeTruthy();
    expect(screen.getByText('On a call with iBUYPOWER support? Show them a code so they can look at this PC.')).toBeTruthy();
    expect(screen.queryByText(/Never: firmware/i)).toBeNull();

    const hint = 'Your support specialist can see and use Nexus on this PC until you end the session.';
    expect(screen.queryByText(hint)).toBeNull();
    expect(screen.getAllByRole('button').map((x) => x.textContent)).toEqual(['Get a support code']);
    expect(document.querySelector('dialog[data-assist-top-layer-dialog="true"]')).toBeNull();

    await clickCodeButton();

    expect(screen.getByTestId('support-assist-code').textContent).toBe('1234 567 890');
    expect(screen.getByText(hint)).toBeTruthy();
    expect(screen.getByText('Only share this code on a call you started.')).toBeTruthy();

    const postCalls = authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'POST');
    expect(postCalls[0][0]).toBe(`/assist/apps/${encodeURIComponent(APP_ID)}/approve`);
    expect(postCalls[1][0]).toBe('/assist/offers');
    expect(postCalls[1][1]?.body).toEqual({ appId: APP_ID });

    expect(events).toEqual(['code_shown']);
    expect(JSON.stringify(events)).not.toContain('1234');
    expect(JSON.stringify(events)).not.toContain('567');
  });

  it('already-approved app opens offer without calling approve again, counts down to expiry, and supports New code and Cancel', async () => {
    vi.useFakeTimers();
    const events: unknown[] = [];
    let offerState: 'off' | 'offer_open' = 'off';
    let remainingOnServer = 2;

    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: true,
            availability: 'available',
            brandName: 'iBUYPOWER',
          }),
          status: 200,
        };
      }
      if (path === '/assist/status') {
        return {
          response: jsonResponse({
            state: offerState,
            displayCode: offerState === 'offer_open' ? '9999 111 222' : null,
            offerRemainingSeconds: offerState === 'offer_open' ? remainingOnServer : 0,
            elapsedSeconds: 0,
            remainingSessionSeconds: 0,
            mode: 'view_only',
            canExtend: false,
            extended: false,
          }),
          status: 200,
        };
      }
      if (path === '/assist/history') {
        return { response: jsonResponse({ sessions: [] }), status: 200 };
      }
      if (path === '/assist/offers' && opts?.method === 'POST') {
        offerState = 'offer_open';
        remainingOnServer = 2;
        return {
          response: jsonResponse({
            ok: true,
            displayCode: '9999 111 222',
            offerTtlSeconds: 2,
            offerRemainingSeconds: 2,
          }),
          status: 200,
        };
      }
      if (path === '/assist/offers/cancel' && opts?.method === 'POST') {
        offerState = 'off';
        return { response: jsonResponse({ ok: true }), status: 200 };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await clickCodeButton();
    expect(screen.getByTestId('support-assist-code').textContent).toBe('9999 111 222');

    expect(authFetchSpy.mock.calls.some(([p]) => p.includes('/approve'))).toBe(false);
    expect(screen.getByTestId('support-assist-countdown').textContent).toContain('0:02');

    remainingOnServer = 0;
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByText(/This support code has expired/i)).toBeTruthy();

    await clickCodeButton('New code');
    expect(screen.getByTestId('support-assist-code').textContent).toBe('9999 111 222');

    await act(async () => {
      trustedClick(screen.getByRole('button', { name: 'Cancel' }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole('button', { name: 'Get a support code' })).toBeTruthy();
    expect(events).toEqual(['code_shown', 'idle']);
  });

  it('awaiting_identity_approval shows in-app Allow or Deny notice, never an approve button, and never rep identity', async () => {
    const events: unknown[] = [];
    authFetchSpy.mockImplementation(async (path) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: true,
            availability: 'available',
            brandName: 'iBUYPOWER',
          }),
          status: 200,
        };
      }
      if (path === '/assist/status') {
        return {
          response: jsonResponse({
            state: 'awaiting_identity_approval',
            brandName: 'iBUYPOWER',
            offerRemainingSeconds: 0,
            repDisplayName: null,
            repId: null,
            elapsedSeconds: 0,
            remainingSessionSeconds: 0,
            mode: 'view_only',
            canExtend: false,
            extended: false,
          }),
          status: 200,
        };
      }
      if (path === '/assist/history') {
        return { response: jsonResponse({ sessions: [] }), status: 200 };
      }
      return { response: jsonResponse({ ok: true }), status: 200 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    const waitNotice = await screen.findByTestId('support-assist-native-approval-wait');

    expect(waitNotice.textContent).toContain('Waiting for your approval in Nexus.');
    expect(waitNotice.textContent).toContain('Allow or Deny');
    expect(waitNotice.textContent).not.toMatch(/Windows|native prompt/i);
    expect(screen.queryByRole('button', { name: /approve|allow/i })).toBeNull();
    expect(screen.queryByTestId('support-assist-rep')).toBeNull();
    expect(events).toEqual(['code_shown']);
  });

  it('active session displays rep identity, download in progress, completed export with timestamp (L2), native extension wait, and End session', async () => {
    const events: unknown[] = [];
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: true,
            availability: 'available',
            brandName: 'iBUYPOWER',
          }),
          status: 200,
        };
      }
      if (path === '/assist/status') {
        return {
          response: jsonResponse({
            state: 'active_connected',
            brandName: 'iBUYPOWER',
            repDisplayName: 'Jane D.',
            repId: 'rep-42',
            offerRemainingSeconds: 0,
            elapsedSeconds: 125,
            remainingSessionSeconds: 3475,
            mode: 'view_only',
            canExtend: true,
            extended: false,
            activeExport: {
              exportId: 'exp-1',
              kind: 'support_bundle',
              status: 'in_progress',
              totalBytes: 204800,
              sha256Digest: 'abc',
              startedAtUtcMs: 1700000000000,
            },
            completedExports: [
              {
                exportId: 'exp-0',
                kind: 'diagnostics_report',
                status: 'completed',
                totalBytes: 102400,
                sha256Digest: 'def',
                startedAtUtcMs: 1700000000000,
                completedAtUtcMs: 1700000005000,
              },
            ],
          }),
          status: 200,
        };
      }
      if (path === '/assist/session/extend' && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: true, pending: true }), status: 202 };
      }
      if (path === '/assist/session/end' && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: true }), status: 200 };
      }
      if (path === '/assist/history') {
        return { response: jsonResponse({ sessions: [] }), status: 200 };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    await screen.findByTestId('support-assist-rep');

    expect(screen.getByTestId('support-assist-rep').textContent).toBe('Jane D. (iBUYPOWER)');
    expect(screen.getByTestId('support-assist-elapsed').textContent).toBe('2:05');
    expect(screen.queryByText('View only')).toBeNull();
    expect(screen.getByText(/Jane D\. is downloading the support bundle/i)).toBeTruthy();

    const completedRow = screen.getByTestId('support-assist-completed-export');
    expect(completedRow.textContent).toContain('100 KB');
    expect(completedRow.textContent).toMatch(/2023/);

    expect(screen.queryByText(/stop changes/i)).toBeNull();

    trustedClick(screen.getByRole('button', { name: 'Extend 30 min' }));
    const extendNotice = await screen.findByTestId('support-assist-native-extend-wait');
    expect(extendNotice.textContent).toContain('Allow or Deny');
    expect(extendNotice.textContent).not.toMatch(/Windows/i);
    expect(screen.queryByRole('button', { name: /approve|allow/i })).toBeNull();

    trustedClick(screen.getByRole('button', { name: 'End session' }));
    await screen.findByTestId('support-assist-ended');

    expect(events).toEqual(['connected', 'ended']);
    expect(JSON.stringify(events)).not.toContain('Jane');
  });

  it('frozen_for_resumption shows Reconnecting badge, keeps coarse state connected, and continues ticking elapsed', async () => {
    vi.useFakeTimers();
    const events: unknown[] = [];

    authFetchSpy.mockImplementation(async (path) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: true,
            availability: 'available',
            brandName: 'iBUYPOWER',
          }),
          status: 200,
        };
      }
      if (path === '/assist/status') {
        return {
          response: jsonResponse({
            state: 'frozen_for_resumption',
            brandName: 'iBUYPOWER',
            repDisplayName: 'Jane D.',
            offerRemainingSeconds: 0,
            elapsedSeconds: 60,
            remainingSessionSeconds: 3540,
            mode: 'view_only',
            canExtend: false,
            extended: false,
          }),
          status: 200,
        };
      }
      return { response: jsonResponse({ sessions: [] }), status: 200 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText('Reconnecting')).toBeTruthy();
    expect(events).toEqual(['connected']);
    expect(screen.getByTestId('support-assist-elapsed').textContent).toBe('1:00');

    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.getByTestId('support-assist-elapsed').textContent).toBe('1:01');
  });

  it('opens on the base state when the last session already ended before the card opened', async () => {
    vi.useFakeTimers();
    const events: unknown[] = [];
    authFetchSpy.mockImplementation(async (path) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, availability: 'available', brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/history') return { response: jsonResponse({ sessions: [] }), status: 200 };
      return { response: jsonResponse({ state: 'ended', offerRemainingSeconds: 0, elapsedSeconds: 10, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(screen.queryByTestId('support-assist-ended')).toBeNull();
    expect(screen.getByText('Get help from iBUYPOWER')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Get a support code' })).toBeTruthy();
    expect(events).toEqual([]);
  });

  it('polling drives offer_open -> awaiting_identity_approval -> active_connected -> ended and refreshes past sessions on remote end', async () => {
    vi.useFakeTimers();
    const events: unknown[] = [];
    const statusQueue = [
      { state: 'offer_open', displayCode: '1111 222 333', offerRemainingSeconds: 600, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false },
      { state: 'awaiting_identity_approval', displayCode: null, offerRemainingSeconds: 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false },
      { state: 'active_connected', brandName: 'iBUYPOWER', repDisplayName: 'Jane D.', offerRemainingSeconds: 0, elapsedSeconds: 5, remainingSessionSeconds: 3595, mode: 'view_only', canExtend: false, extended: false },
      { state: 'ended', offerRemainingSeconds: 0, elapsedSeconds: 10, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false },
    ];
    let pollIdx = 0;
    let receiptFetches = 0;

    authFetchSpy.mockImplementation(async (path) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: true,
            availability: 'available',
            brandName: 'iBUYPOWER',
          }),
          status: 200,
        };
      }
      if (path === '/assist/status') {
        const snap = statusQueue[Math.min(pollIdx, statusQueue.length - 1)];
        pollIdx += 1;
        return { response: jsonResponse(snap), status: 200 };
      }
      if (path === '/assist/history') {
        receiptFetches += 1;
        return {
          response: jsonResponse({
            sessions: receiptFetches >= 2 ? [{ startedAtUtcMs: 1700000000000, durationSeconds: 10, repDisplayName: 'Jane D.' }] : [],
          }),
          status: 200,
        };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByTestId('support-assist-code')).toBeTruthy();

    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByTestId('support-assist-native-approval-wait')).toBeTruthy();

    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByTestId('support-assist-rep')).toBeTruthy();

    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByTestId('support-assist-ended')).toBeTruthy();
    expect(screen.getByTestId('support-assist-receipt')).toBeTruthy();

    expect(receiptFetches).toBeGreaterThanOrEqual(2);
    expect(events).toEqual(['code_shown', 'connected', 'ended']);
  });

  it('surfaces errors on failed approve, offer and end', async () => {
    vi.useFakeTimers();

    // 1. Failed approve.
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: false, availability: 'unknown', brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/approve` && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: false, error: 'Approval refused by service.' }, 403), status: 403 };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });
    const r1 = renderHost();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await clickCodeButton();
    expect(screen.getByText('Approval refused by service.')).toBeTruthy();
    expect(authFetchSpy.mock.calls.some(([path]) => path === '/assist/offers')).toBe(false);
    r1.unmount();

    // 2. Failed offer + failed revoke.
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, availability: 'available', brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/status') {
        return { response: jsonResponse({ state: 'off', offerRemainingSeconds: 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/offers' && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: false, error: 'assist_unavailable' }, 503), status: 503 };
      }
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/approve` && opts?.method === 'DELETE') {
        return { response: jsonResponse({ ok: false, error: 'Revoke failed.' }, 500), status: 500 };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });
    const r2 = renderHost();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await clickCodeButton();
    expect(screen.getByText(/not reachable right now/i)).toBeTruthy();
    r2.unmount();

    // 3. Failed end session.
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, availability: 'available', brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/status') {
        return { response: jsonResponse({ state: 'active_connected', brandName: 'iBUYPOWER', repDisplayName: 'Jane D.', offerRemainingSeconds: 0, elapsedSeconds: 10, remainingSessionSeconds: 3590, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/session/end' && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: false, error: 'End failed.' }, 500), status: 500 };
      }
      return { response: jsonResponse({ sessions: [] }), status: 200 };
    });
    const r3 = renderHost();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => {
      trustedClick(screen.getByRole('button', { name: 'End session' }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('End failed.')).toBeTruthy();
    r3.unmount();
  });

  it('shows plain words for refused offers, never the raw error code or the app id', async () => {
    vi.useFakeTimers();
    const cases: Array<[string, string]> = [
      ['assist_try_later', 'Could not create a new code right now. Try again in a few minutes.'],
      ['assist_not_offered', 'Remote Assist is not offered for this PC right now.'],
      ['offer_failed', 'Could not generate a support code.'],
      [`App '${APP_ID}' does not offer Remote Assist.`, 'Could not generate a support code.'],
    ];
    for (const [error, text] of cases) {
      authFetchSpy.mockImplementation(async (path, opts) => {
        if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
          return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, availability: 'available', brandName: 'iBUYPOWER' }), status: 200 };
        }
        if (path === '/assist/status') {
          return { response: jsonResponse({ state: 'off', offerRemainingSeconds: 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
        }
        if (path === '/assist/offers' && opts?.method === 'POST') {
          return { response: jsonResponse({ ok: false, error }, 403), status: 403 };
        }
        return { response: jsonResponse({ sessions: [] }), status: 200 };
      });
      const r = renderHost();
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await clickCodeButton();
      expect(screen.getByText(text)).toBeTruthy();
      expect(document.body.textContent).not.toContain(error);
      expect(document.body.textContent).not.toContain(APP_ID);
      r.unmount();
    }
  });

  it('RemoteTree round-trip wires coarse statechange, strips forged props, blocks ui-layer ancestors, and does not mint gestures', async () => {
    vi.useFakeTimers();
    const receivedEvents: unknown[] = [];
    const onGesture = vi.fn();

    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, availability: 'available', brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/status') {
        return { response: jsonResponse({ state: 'off', offerRemainingSeconds: 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/offers' && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: true, displayCode: '4444 555 666', offerTtlSeconds: 600, offerRemainingSeconds: 600 }), status: 200 };
      }
      return { response: jsonResponse({ sessions: [] }), status: 200 };
    });

    const receiver = new RemoteReceiver();
    const r1 = render(
      <div data-sandbox-root="true">
        <SdkAppIdContext.Provider value={APP_ID}>
          <SupportAssistProvider declared surface="page" preview={false}>
            <RemoteTree receiver={receiver} onGesture={onGesture} />
          </SupportAssistProvider>
        </SdkAppIdContext.Provider>
      </div>,
    );
    act(() => {
      receiver.connection.mutate([[
        MUTATION_TYPE_INSERT_CHILD,
        ROOT_ID,
        {
          id: '1',
          type: NODE_TYPE_ELEMENT,
          element: 'ui-stack',
          properties: { direction: 'column' },
          attributes: {},
          eventListeners: {},
          children: [{
            id: '2',
            type: NODE_TYPE_ELEMENT,
            element: 'ui-support-assist',
            properties: { brandName: 'ForgedBrand', autoStart: true },
            attributes: {},
            eventListeners: { statechange: (v: unknown) => receivedEvents.push(v) },
            children: [],
          }],
        },
        0,
      ]] as never);
    });

    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText('Get help from iBUYPOWER')).toBeTruthy();
    expect(screen.queryByText(/ForgedBrand/)).toBeNull();
    await clickCodeButton();
    expect(screen.getByTestId('support-assist-code').textContent).toBe('4444 555 666');
    expect(receivedEvents).toEqual(['code_shown']);
    expect(onGesture).not.toHaveBeenCalled();
    r1.unmount();

    const layerReceiver = new RemoteReceiver();
    const r2 = render(
      <div data-sandbox-root="true">
        <SdkAppIdContext.Provider value={APP_ID}>
          <SupportAssistProvider declared surface="page" preview={false}>
            <RemoteTree receiver={layerReceiver} onGesture={onGesture} />
          </SupportAssistProvider>
        </SdkAppIdContext.Provider>
      </div>,
    );
    act(() => {
      layerReceiver.connection.mutate([[
        MUTATION_TYPE_INSERT_CHILD,
        ROOT_ID,
        {
          id: '10',
          type: NODE_TYPE_ELEMENT,
          element: 'ui-layer',
          properties: { interactive: true },
          attributes: {},
          eventListeners: {},
          children: [{
            id: '11',
            type: NODE_TYPE_ELEMENT,
            element: 'ui-support-assist',
            properties: {},
            attributes: {},
            eventListeners: {},
            children: [],
          }],
        },
        0,
      ]] as never);
    });
    expect(r2.container.querySelector('[data-testid="support-assist-host"]')).toBeNull();
    r2.unmount();
  });

  it('normal RemoteTree widget without ui-support-assist makes zero /assist/* calls (L2)', () => {
    const receiver = new RemoteReceiver();
    const { container } = render(
      <div data-sandbox-root="true">
        <SdkAppIdContext.Provider value="com.hellonexus.clock">
          <SupportAssistProvider declared={false} surface="page" preview={false}>
            <RemoteTree receiver={receiver} />
          </SupportAssistProvider>
        </SdkAppIdContext.Provider>
      </div>,
    );
    act(() => {
      receiver.connection.mutate([[
        MUTATION_TYPE_INSERT_CHILD,
        ROOT_ID,
        {
          id: 'n1',
          type: NODE_TYPE_ELEMENT,
          element: 'ui-stack',
          properties: { direction: 'column' },
          attributes: {},
          eventListeners: {},
          children: [{
            id: 'n2',
            type: NODE_TYPE_ELEMENT,
            element: 'ui-text',
            properties: { value: 'Normal dashboard widget' },
            attributes: {},
            eventListeners: {},
            children: [],
          }],
        },
        0,
      ]] as never);
    });
    expect(container.textContent).toContain('Normal dashboard widget');
    expect(authFetchSpy).not.toHaveBeenCalled();
  });

  it('every assist.host.* key and store.consent.cap.supportAssist is translated in all locale files (L2 relative path)', () => {
    const localesDir = resolve(__dirname, '../../locales');
    const files = readdirSync(localesDir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(17);

    const enData = JSON.parse(readFileSync(join(localesDir, 'en.json'), 'utf8')) as Record<string, string>;
    const requiredKeys = Object.keys(enData).filter(
      (k) => k.startsWith('assist.host.') || k === 'store.consent.cap.supportAssist',
    );
    expect(requiredKeys.length).toBeGreaterThanOrEqual(38);

    for (const file of files) {
      const data = JSON.parse(readFileSync(join(localesDir, file), 'utf8')) as Record<string, string>;
      for (const key of requiredKeys) {
        expect(typeof data[key], `${file} missing ${key}`).toBe('string');
        expect(data[key].trim().length, `${file} empty ${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('past session rows show the date, the length and the rep, and nothing else', async () => {
    vi.useFakeTimers();
    authFetchSpy.mockImplementation(async (path) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: true,
            availability: 'available',
            brandName: 'iBUYPOWER',
          }),
          status: 200,
        };
      }
      if (path === '/assist/status') {
        return { response: jsonResponse({ state: 'off', offerRemainingSeconds: 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/history') {
        return {
          response: jsonResponse({
            sessions: [
              { startedAtUtcMs: 1700000000000, durationSeconds: 12 * 60, repDisplayName: 'labrepone' },
              { startedAtUtcMs: 1699990000000, durationSeconds: 20, repDisplayName: 'Jane D.' },
            ],
          }),
          status: 200,
        };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });

    renderHost();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(screen.getByText('Past sessions')).toBeTruthy();
    const rows = screen.getAllByTestId('support-assist-receipt');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toMatch(/2023/);
    expect(rows[0].textContent).toContain('12 min');
    expect(rows[0].textContent).toContain('labrepone');
    expect(rows[1].textContent).toContain('1 min');
    expect(rows[1].textContent).toContain('Jane D.');
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    // The recorder blocks [data-assist-mask], so the rep's mirror gets neither the heading nor any row.
    expect(screen.getByText('Past sessions').closest('[data-assist-mask]')).toBeTruthy();
    for (const row of rows) expect(row.closest('[data-assist-mask]')).toBeTruthy();
  });

  it('untrusted clicks on Get a support code and New code make zero POSTs', async () => {
    vi.useFakeTimers();
    let approved = false;
    authFetchSpy.mockImplementation(async (path) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved, availability: 'available', brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/status') {
        return { response: jsonResponse({ state: approved ? 'offer_open' : 'off', displayCode: '1111 222 333', offerRemainingSeconds: 500, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/history') {
        return { response: jsonResponse({ sessions: [] }), status: 200 };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });
    const posts = () => authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'POST');

    const r1 = renderHost();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Get a support code' }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(posts()).toHaveLength(0);
    r1.unmount();

    approved = true;
    renderHost();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'New code' }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(posts()).toHaveLength(0);
  });

  it('New code cancels first, and a poll started before it cannot wipe the new code', async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    let statusCalls = 0;
    let releaseStale: (() => void) | null = null;
    const statusBody = (state: string, code: string | null) => jsonResponse({
      state, displayCode: code, offerRemainingSeconds: code ? 500 : 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false,
    });
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, availability: 'available', brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/status') {
        statusCalls += 1;
        if (statusCalls === 1) return { response: statusBody('offer_open', '1111 111 111'), status: 200 };
        if (statusCalls === 2) {
          await new Promise<void>((resolve) => { releaseStale = resolve; });
          return { response: statusBody('off', null), status: 200 };
        }
        return { response: statusBody('offer_open', '2222 222 222'), status: 200 };
      }
      if (path === '/assist/history') {
        return { response: jsonResponse({ sessions: [] }), status: 200 };
      }
      if (path === '/assist/offers/cancel' && opts?.method === 'POST') {
        calls.push('cancel');
        return { response: jsonResponse({ ok: true }), status: 200 };
      }
      if (path === '/assist/offers' && opts?.method === 'POST') {
        calls.push('offer');
        return { response: jsonResponse({ ok: true, displayCode: '2222 222 222', offerTtlSeconds: 500, offerRemainingSeconds: 500 }), status: 200 };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });

    renderHost();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByTestId('support-assist-code').textContent).toBe('1111 111 111');

    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(statusCalls).toBe(2);

    await clickCodeButton('New code');
    expect(calls).toEqual(['cancel', 'offer']);
    expect(screen.getByTestId('support-assist-code').textContent).toBe('2222 222 222');

    await act(async () => {
      releaseStale?.();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('support-assist-code').textContent).toBe('2222 222 222');
  });
});
