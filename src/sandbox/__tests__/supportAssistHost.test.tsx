// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import { ROOT_ID, NODE_TYPE_ELEMENT, MUTATION_TYPE_INSERT_CHILD } from '@remote-dom/core';
import { UI_ELEMENTS } from '../contract/elements';
import { SdkAppIdContext } from '../appIdContext';
import { SupportAssistProvider } from '../supportAssistContext';
import { SupportAssistHost, setTrustedEventVerifierForTest } from '../ui/SupportAssistHost';
import { Layer } from '../ui/LayerStage';
import { CardHost } from '../ui/richComponents';
import { RemoteTree } from '../RemoteTree';
import { SUPPORT_ASSIST_CONSENT_VERSION } from '../supportAssistClient';
import * as serviceApi from '../../api/service';
import en from '../../locales/en.json';

const assistModeMock = vi.hoisted(() => ({ value: false }));

vi.mock('../../api/assistTransport', () => ({
  isAssistMode: () => assistModeMock.value,
}));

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
function trustedClick(el: Element, coords: { clientX?: number; clientY?: number } = {}): void {
  const ev = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    clientX: coords.clientX ?? 0,
    clientY: coords.clientY ?? 0,
  });
  TRUSTED_EVENTS.add(ev);
  fireEvent(el, ev);
}

/** Clicks Show code on the inline card and confirms inside the portaled consent modal. */
async function clickShowCodeAndConfirm(): Promise<void> {
  const openBtn = await screen.findByRole('button', { name: 'Show code' });
  trustedClick(openBtn);
  const dialog = await screen.findByRole('alertdialog');
  const confirmBtn = within(dialog).getByRole('button', { name: 'Show code' });
  trustedClick(confirmBtn);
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
  const blobSpy = vi.spyOn(serviceApi, 'fetchServiceBlobWithHeaders');

  beforeEach(() => {
    vi.clearAllMocks();
    serviceApi.setActiveTransport(null);
    assistModeMock.value = false;
    setTrustedEventVerifierForTest((e) => e.isTrusted === true || TRUSTED_EVENTS.has(e.nativeEvent));
    authFetchSpy.mockResolvedValue({ response: jsonResponse({ ok: false }, 404), status: 404 });
    blobSpy.mockResolvedValue(null);
  });

  afterEach(() => {
    setTrustedEventVerifierForTest(null);
    serviceApi.setActiveTransport(null);
    assistModeMock.value = false;
    vi.useRealTimers();
  });

  it('contract exposes zero properties and only the coarse statechange event', () => {
    const spec = UI_ELEMENTS['ui-support-assist'];
    expect(spec.properties).toEqual([]);
    expect(spec.events).toEqual(['statechange']);
  });

  it('renders nothing and makes zero service calls when undeclared, non-page, preview, assist mode, or tunnel active', () => {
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

    assistModeMock.value = true;
    const { container: c1, unmount: u1 } = renderHost();
    expect(c1.querySelector('[data-testid="support-assist-host"]')).toBeNull();
    u1();

    assistModeMock.value = false;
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
      { appId: APP_ID, marketplaceVerified: false, declaresSupportAssist: true, approved: false, directoryListed: null },
      { appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: false, approved: false, directoryListed: null },
      { appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: false, directoryListed: false },
      { appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, directoryListed: false },
      { appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, directoryListed: true, pcEligible: false },
    ]) {
      authFetchSpy.mockResolvedValueOnce({ response: jsonResponse(ineligible), status: 200 });
      const r = renderHost();
      await waitFor(() => expect(authFetchSpy).toHaveBeenCalled());
      expect(r.container.querySelector('[data-testid="support-assist-host"]')).toBeNull();
      r.unmount();
    }
  });

  it('H1: refuses to render inside ui-layer, interactive ui-card, or redressing containers (opacity, pointer-events, transform, clip-path, overflow hidden)', async () => {
    authFetchSpy.mockResolvedValue({
      response: jsonResponse({
        appId: APP_ID,
        marketplaceVerified: true,
        declaresSupportAssist: true,
        approved: false,
        directoryListed: null,
        brandName: 'iBUYPOWER',
      }),
      status: 200,
    });

    // Inside ui-layer (with decoy overlay sibling).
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

    // Inside interactive ui-card.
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

    // Redressing CSS ancestors inside the sandbox root.
    const redressingStyles: React.CSSProperties[] = [
      { opacity: 0.5 },
      { pointerEvents: 'none' },
      { transform: 'scale(0.5)' },
      { clipPath: 'inset(10px)' },
      { overflow: 'hidden' },
    ];
    for (const style of redressingStyles) {
      const rStyle = render(
        <div data-sandbox-root="true">
          <div style={style}>
            <SdkAppIdContext.Provider value={APP_ID}>
              <SupportAssistProvider declared surface="page" preview={false}>
                <SupportAssistHost />
              </SupportAssistProvider>
            </SdkAppIdContext.Provider>
          </div>
        </div>,
      );
      await waitFor(() => {
        expect(rStyle.container.querySelector('[data-testid="support-assist-host"]')).toBeNull();
      });
      rStyle.unmount();
    }
  });

  it('H1 & L1: rejects untrusted clicks, obscured hit-test overlays, shrunk buttons, and Enter key on portaled consent modal', async () => {
    authFetchSpy.mockResolvedValue({
      response: jsonResponse({
        appId: APP_ID,
        marketplaceVerified: true,
        declaresSupportAssist: true,
        approved: false,
        directoryListed: null,
        brandName: 'iBUYPOWER',
      }),
      status: 200,
    });

    const { container } = renderHost();
    const showCodeBtn = await screen.findByRole('button', { name: 'Show code' });

    // 1. Untrusted synthetic click is rejected (L1).
    fireEvent.click(showCodeBtn);
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // 2. Hit-test covered by a decoy overlay is rejected (H1).
    const decoy = document.createElement('div');
    document.body.appendChild(decoy);
    const origElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn(() => decoy);
    try {
      trustedClick(showCodeBtn, { clientX: 50, clientY: 50 });
      expect(screen.queryByRole('alertdialog')).toBeNull();
    } finally {
      document.elementFromPoint = origElementFromPoint;
      document.body.removeChild(decoy);
    }

    // 3. Shrunk button (10x10) is rejected (H1).
    const rectSpy = vi.spyOn(showCodeBtn, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 10, bottom: 10, width: 10, height: 10, toJSON: () => ({}),
    });
    trustedClick(showCodeBtn);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    rectSpy.mockRestore();

    // 4. Real trusted click opens the portaled consent modal on document.body (outside sandbox root).
    trustedClick(showCodeBtn);
    const dialog = await screen.findByRole('alertdialog');
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    // Cancel is on the left, Show code on the right.
    const cancelBtn = within(dialog).getByRole('button', { name: 'Cancel' });
    const modalConfirmBtn = within(dialog).getByRole('button', { name: 'Show code' });
    expect(cancelBtn.compareDocumentPosition(modalConfirmBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Pressing Enter inside modal does NOT submit (disableEnter).
    fireEvent.keyDown(dialog, { key: 'Enter' });
    expect(authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'POST')).toHaveLength(0);

    // Untrusted click on modal confirm button is also rejected.
    fireEvent.click(modalConfirmBtn);
    expect(authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'POST')).toHaveLength(0);
  });

  it('M1: stops click and pointer event propagation to ancestor elements', async () => {
    authFetchSpy.mockResolvedValue({
      response: jsonResponse({
        appId: APP_ID,
        marketplaceVerified: true,
        declaresSupportAssist: true,
        approved: false,
        directoryListed: null,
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

    const btn = await screen.findByRole('button', { name: 'Show code' });
    fireEvent.pointerDown(btn);
    trustedClick(btn);
    expect(ancestorPointerDown).not.toHaveBeenCalled();
    expect(ancestorClick).not.toHaveBeenCalled();
  });

  it('first-use consent screen makes zero offer/status calls before user confirms portaled modal, approves once then opens offer with consentVersion, and emits only coarse state', async () => {
    const events: unknown[] = [];
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: false,
            directoryListed: null,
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

    await screen.findByText(/Get remote help from iBUYPOWER/i);
    expect(screen.getByText(/Never: firmware, your files/i)).toBeTruthy();
    expect(screen.getByText(new RegExp(SUPPORT_ASSIST_CONSENT_VERSION))).toBeTruthy();
    expect(authFetchSpy.mock.calls.map((c) => c[0])).toEqual([`/assist/apps/${encodeURIComponent(APP_ID)}/status`]);
    expect(events).toEqual([]);

    await clickShowCodeAndConfirm();

    await screen.findByTestId('support-assist-code');
    expect(screen.getByTestId('support-assist-code').textContent).toBe('1234 567 890');

    const postCalls = authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'POST');
    expect(postCalls[0][0]).toBe(`/assist/apps/${encodeURIComponent(APP_ID)}/approve`);
    expect(postCalls[1][0]).toBe('/assist/offers');
    expect(JSON.parse(String(postCalls[1][1]?.body))).toEqual({
      appId: APP_ID,
      consentVersion: SUPPORT_ASSIST_CONSENT_VERSION,
    });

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
            directoryListed: true,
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
      if (path === '/assist/receipts') {
        return { response: jsonResponse({ receipts: [], integrityCompromised: false }), status: 200 };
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
    await act(async () => { await Promise.resolve(); });
    trustedClick(screen.getByRole('button', { name: 'Show code' }));
    const dialog = screen.getByRole('alertdialog');
    await act(async () => {
      trustedClick(within(dialog).getByRole('button', { name: 'Show code' }));
      await Promise.resolve();
    });
    expect(screen.getByTestId('support-assist-code').textContent).toBe('9999 111 222');

    expect(authFetchSpy.mock.calls.some(([p]) => p.includes('/approve'))).toBe(false);
    expect(screen.getByTestId('support-assist-countdown').textContent).toContain('0:02');

    // M2: Turn off remote support is reachable during an open offer.
    expect(screen.getByRole('button', { name: 'Turn off remote support' })).toBeTruthy();

    remainingOnServer = 0;
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByText(/This support code has expired/i)).toBeTruthy();

    await act(async () => {
      trustedClick(screen.getByRole('button', { name: 'New code' }));
      await Promise.resolve();
    });
    expect(screen.getByTestId('support-assist-code').textContent).toBe('9999 111 222');

    await act(async () => {
      trustedClick(screen.getByRole('button', { name: 'Cancel' }));
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'Show code' })).toBeTruthy();
    expect(events).toEqual(['code_shown', 'idle']);
  });

  it('awaiting_identity_approval shows native prompt notice, never an approve button, and never rep identity', async () => {
    const events: unknown[] = [];
    authFetchSpy.mockImplementation(async (path) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: true,
            directoryListed: true,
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
      if (path === '/assist/receipts') {
        return { response: jsonResponse({ receipts: [], integrityCompromised: false }), status: 200 };
      }
      return { response: jsonResponse({ ok: true }), status: 200 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    await screen.findByTestId('support-assist-native-approval-wait');

    expect(screen.queryByRole('button', { name: /approve|allow/i })).toBeNull();
    expect(screen.queryByTestId('support-assist-rep')).toBeNull();
    expect(events).toEqual(['code_shown']);
  });

  it('active session displays rep identity, View only mode, download in progress, completed export with timestamp (L2), native extension wait, and End session', async () => {
    const events: unknown[] = [];
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: true,
            directoryListed: true,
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
      if (path === '/assist/receipts') {
        return { response: jsonResponse({ receipts: [], integrityCompromised: false }), status: 200 };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    await screen.findByTestId('support-assist-rep');

    expect(screen.getByTestId('support-assist-rep').textContent).toBe('Jane D. (iBUYPOWER)');
    expect(screen.getByTestId('support-assist-elapsed').textContent).toBe('2:05');
    expect(screen.getAllByText('View only').length).toBeGreaterThan(0);
    expect(screen.getByText(/Jane D\. is downloading the support bundle/i)).toBeTruthy();

    // L2: completed export includes both timestamp and byte size.
    const completedRow = screen.getByTestId('support-assist-completed-export');
    expect(completedRow.textContent).toContain('100 KB');
    expect(completedRow.textContent).toMatch(/2023/);

    expect(screen.queryByText(/stop changes/i)).toBeNull();

    trustedClick(screen.getByRole('button', { name: 'Extend 30 min' }));
    await screen.findByTestId('support-assist-native-extend-wait');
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
            directoryListed: true,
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
      return { response: jsonResponse({ receipts: [], integrityCompromised: false }), status: 200 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText('Reconnecting')).toBeTruthy();
    expect(events).toEqual(['connected']);
    expect(screen.getByTestId('support-assist-elapsed').textContent).toBe('1:00');

    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.getByTestId('support-assist-elapsed').textContent).toBe('1:01');
  });

  it('M2: Turn off remote support is reachable during an active session, ends it via DELETE /approve, and emits ended', async () => {
    const events: unknown[] = [];
    const revokeCalled = vi.fn();

    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return {
          response: jsonResponse({
            appId: APP_ID,
            marketplaceVerified: true,
            declaresSupportAssist: true,
            approved: true,
            directoryListed: true,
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
            offerRemainingSeconds: 0,
            elapsedSeconds: 30,
            remainingSessionSeconds: 3570,
            mode: 'view_only',
            canExtend: false,
            extended: false,
          }),
          status: 200,
        };
      }
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/approve` && opts?.method === 'DELETE') {
        revokeCalled();
        return { response: jsonResponse({ ok: true }), status: 200 };
      }
      return { response: jsonResponse({ receipts: [], integrityCompromised: false }), status: 200 };
    });

    renderHost({ onStateChange: (s) => events.push(s) });
    await screen.findByTestId('support-assist-rep');

    trustedClick(screen.getByRole('button', { name: 'Turn off remote support' }));
    const dialog = await screen.findByRole('alertdialog');
    trustedClick(within(dialog).getByRole('button', { name: 'Turn off' }));

    await waitFor(() => expect(revokeCalled).toHaveBeenCalledTimes(1));
    await screen.findByText(/Selecting Show code enables remote support/i);
    expect(events).toEqual(['connected', 'ended', 'idle']);
  });

  it('polling drives offer_open -> awaiting_identity_approval -> active_connected -> ended and refreshes receipts on remote end', async () => {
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
            directoryListed: true,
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
      if (path === '/assist/receipts') {
        receiptFetches += 1;
        return {
          response: jsonResponse({
            receipts: receiptFetches >= 2
              ? [{ localSessionId: '00000000-0000-4000-8000-000000000077', sessionId: 'sess-77', isClosed: true, startedAtUtcMs: 1700000000000, endedAtUtcMs: 1700000010000, entryCount: 2, checkpointCount: 1, endReason: 'ended_by_rep' }]
              : [],
            integrityCompromised: false,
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

  it('surfaces errors on failed approve, offer, end, revoke, and shows integrityCompromised warning banner', async () => {
    // 1. Failed approve.
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: false, directoryListed: null, brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/approve` && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: false, error: 'Approval refused by service.' }, 403), status: 403 };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });
    const r1 = renderHost();
    await clickShowCodeAndConfirm();
    await screen.findByText('Approval refused by service.');
    r1.unmount();

    // 2. Failed offer + integrityCompromised warning + failed revoke.
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, directoryListed: true, brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/status') {
        return { response: jsonResponse({ state: 'off', offerRemainingSeconds: 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/receipts') {
        return { response: jsonResponse({ receipts: [], integrityCompromised: true }), status: 200 };
      }
      if (path === '/assist/offers' && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: false, error: 'Directory unavailable.' }, 403), status: 403 };
      }
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/approve` && opts?.method === 'DELETE') {
        return { response: jsonResponse({ ok: false, error: 'Revoke failed.' }, 500), status: 500 };
      }
      return { response: jsonResponse({ ok: false }, 404), status: 404 };
    });
    const r2 = renderHost();
    await screen.findByText(/integrity issue/i);
    await clickShowCodeAndConfirm();
    await screen.findByText('Directory unavailable.');

    trustedClick(screen.getByRole('button', { name: 'Turn off remote support' }));
    const dialog = await screen.findByRole('alertdialog');
    trustedClick(within(dialog).getByRole('button', { name: 'Turn off' }));
    await screen.findByText('Revoke failed.');
    r2.unmount();

    // 3. Failed end session.
    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, directoryListed: true, brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/status') {
        return { response: jsonResponse({ state: 'active_connected', brandName: 'iBUYPOWER', repDisplayName: 'Jane D.', offerRemainingSeconds: 0, elapsedSeconds: 10, remainingSessionSeconds: 3590, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/session/end' && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: false, error: 'End failed.' }, 500), status: 500 };
      }
      return { response: jsonResponse({ receipts: [], integrityCompromised: false }), status: 200 };
    });
    const r3 = renderHost();
    await screen.findByTestId('support-assist-rep');
    trustedClick(screen.getByRole('button', { name: 'End session' }));
    await screen.findByText('End failed.');
    r3.unmount();
  });

  it('renders past session receipts with deferred URL.revokeObjectURL (L3) and turns off remote support via ConfirmModal (Cancel left)', async () => {
    vi.useFakeTimers();
    const revokeCalled = vi.fn();
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const revokeUrlSpy = vi.fn();
    URL.createObjectURL = vi.fn(() => 'blob:mock-receipt');
    URL.revokeObjectURL = revokeUrlSpy;

    try {
      authFetchSpy.mockImplementation(async (path, opts) => {
        if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
          return {
            response: jsonResponse({
              appId: APP_ID,
              marketplaceVerified: true,
              declaresSupportAssist: true,
              approved: true,
              directoryListed: true,
              brandName: 'iBUYPOWER',
            }),
            status: 200,
          };
        }
        if (path === '/assist/status') {
          return {
            response: jsonResponse({
              state: 'off',
              offerRemainingSeconds: 0,
              elapsedSeconds: 0,
              remainingSessionSeconds: 0,
              mode: 'view_only',
              canExtend: false,
              extended: false,
            }),
            status: 200,
          };
        }
        if (path === '/assist/receipts') {
          return {
            response: jsonResponse({
              receipts: [
                {
                  localSessionId: '00000000-0000-4000-8000-000000000099',
                  sessionId: 'sess-99',
                  isClosed: true,
                  startedAtUtcMs: 1700000000000,
                  endedAtUtcMs: 1700000300000,
                  entryCount: 4,
                  checkpointCount: 1,
                  endReason: 'ended_by_customer',
                },
              ],
              integrityCompromised: false,
            }),
            status: 200,
          };
        }
        if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/approve` && opts?.method === 'DELETE') {
          revokeCalled();
          return { response: jsonResponse({ ok: true }), status: 200 };
        }
        return { response: jsonResponse({ ok: false }, 404), status: 404 };
      });

      blobSpy.mockResolvedValueOnce({
        blob: new Blob(['{"receipt":true}'], { type: 'application/json' }),
        headers: new Headers({ 'content-disposition': 'attachment; filename="assist-receipt-00000000-0000-4000-8000-000000000099.json"' }),
      });

      renderHost();
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(screen.getByTestId('support-assist-receipt')).toBeTruthy();

      await act(async () => {
        trustedClick(screen.getByRole('button', { name: 'Export' }));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(blobSpy).toHaveBeenCalledWith(
        '/assist/receipts/00000000-0000-4000-8000-000000000099/export',
      );

      // L3: revokeObjectURL is NOT called synchronously, but IS called after 1000ms.
      expect(revokeUrlSpy).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-receipt');

      trustedClick(screen.getByRole('button', { name: 'Turn off remote support' }));
      const dialog = screen.getByRole('alertdialog');
      const cancelBtn = within(dialog).getByRole('button', { name: 'Cancel' });
      const confirmBtn = within(dialog).getByRole('button', { name: 'Turn off' });
      expect(cancelBtn.compareDocumentPosition(confirmBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      await act(async () => {
        trustedClick(confirmBtn);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(revokeCalled).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Selecting Show code enables remote support/i)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Turn off remote support' })).toBeNull();
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('RemoteTree round-trip wires coarse statechange, strips forged props, blocks ui-layer/interactive ancestors, and does not mint gestures', async () => {
    const receivedEvents: unknown[] = [];
    const onGesture = vi.fn();

    authFetchSpy.mockImplementation(async (path, opts) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, directoryListed: true, brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/status') {
        return { response: jsonResponse({ state: 'off', offerRemainingSeconds: 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/offers' && opts?.method === 'POST') {
        return { response: jsonResponse({ ok: true, displayCode: '4444 555 666', offerTtlSeconds: 600, offerRemainingSeconds: 600 }), status: 200 };
      }
      return { response: jsonResponse({ receipts: [], integrityCompromised: false }), status: 200 };
    });

    // 1. Valid placement inside ui-stack -> renders, emits coarse 'code_shown', zero gestures minted.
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

    await screen.findByText(/Get remote help from iBUYPOWER/i);
    expect(screen.queryByText(/ForgedBrand/)).toBeNull();
    await clickShowCodeAndConfirm();
    await screen.findByTestId('support-assist-code');
    expect(receivedEvents).toEqual(['code_shown']);
    expect(onGesture).not.toHaveBeenCalled();
    r1.unmount();

    // 2. Placement inside ui-layer via RemoteTree -> blocked, renders nothing.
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

  it('normal widget tree without ui-support-assist makes zero /assist/* calls', () => {
    const { container } = render(
      <SdkAppIdContext.Provider value="com.hellonexus.clock">
        <SupportAssistProvider declared={false} surface="page" preview={false}>
          <div data-testid="normal-widget">Normal dashboard content</div>
        </SupportAssistProvider>
      </SdkAppIdContext.Provider>,
    );
    expect(container.textContent).toContain('Normal dashboard content');
    expect(authFetchSpy).not.toHaveBeenCalled();
  });

  it('every assist.host.* key and store.consent.cap.supportAssist is translated in all locale files', () => {
    const localesDir = join(process.cwd(), 'src/locales');
    const files = readdirSync(localesDir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(17);

    const enData = JSON.parse(readFileSync(join(localesDir, 'en.json'), 'utf8')) as Record<string, string>;
    const requiredKeys = Object.keys(enData).filter(
      (k) => k.startsWith('assist.host.') || k === 'store.consent.cap.supportAssist',
    );
    expect(requiredKeys.length).toBeGreaterThanOrEqual(50);

    for (const file of files) {
      const data = JSON.parse(readFileSync(join(localesDir, file), 'utf8')) as Record<string, string>;
      for (const key of requiredKeys) {
        expect(typeof data[key], `${file} missing ${key}`).toBe('string');
        expect(data[key].trim().length, `${file} empty ${key}`).toBeGreaterThan(0);
      }
    }
  });
});
