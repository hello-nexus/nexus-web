// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import { ROOT_ID, NODE_TYPE_ELEMENT, MUTATION_TYPE_INSERT_CHILD } from '@remote-dom/core';
import { UI_ELEMENTS } from '../contract/elements';
import { SdkAppIdContext } from '../appIdContext';
import { SupportAssistProvider } from '../supportAssistContext';
import { SupportAssistHost, setTrustedEventVerifierForTest } from '../ui/SupportAssistHost';
import { ASSIST_DIALOG_DWELL_MS } from '../ui/AssistTopLayerDialog';
import { isAssistDialogOpen } from '../assistDialogLock';
import { Layer, YouTube } from '../ui/LayerStage';
import { CardHost, ConfirmHost, MediaImportHost, SelectHost, TooltipHost } from '../ui/richComponents';
import { MediaImportProvider } from '../mediaImportContext';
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

  it('refuses to render inside ui-layer or interactive ui-card', () => {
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

  it('native top-layer <dialog> enforces 700ms dwell, visibility reset, pointerdown stability, Cancel-left focus, Escape return-focus, and blocks untrusted clicks', async () => {
    vi.useFakeTimers();
    const showModalSpy = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    const closeSpy = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
    HTMLDialogElement.prototype.showModal = showModalSpy;
    HTMLDialogElement.prototype.close = closeSpy;

    authFetchSpy.mockResolvedValue({
      response: jsonResponse({
        appId: APP_ID,
        marketplaceVerified: true,
        declaresSupportAssist: true,
        approved: true,
        directoryListed: null,
        brandName: 'iBUYPOWER',
      }),
      status: 200,
    });

    const { container } = renderHost();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const turnOffBtn = screen.getByRole('button', { name: 'Turn off remote support' });
    turnOffBtn.focus();

    // Untrusted synthetic click is rejected.
    fireEvent.click(turnOffBtn);
    expect(document.querySelector('dialog[data-assist-top-layer-dialog="true"]')).toBeNull();

    // Real trusted click opens native <dialog> via showModal(), portaled to document.body outside sandbox root.
    trustedClick(turnOffBtn);
    const dialog = document.querySelector<HTMLDialogElement>('dialog[data-assist-top-layer-dialog="true"]');
    expect(dialog).not.toBeNull();
    expect(showModalSpy).toHaveBeenCalledTimes(1);
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(isAssistDialogOpen()).toBe(true);

    // Cancel is on the left and initially focused; confirm is disabled during the 700ms dwell.
    const cancelBtn = within(dialog!).getByRole('button', { name: 'Cancel' });
    const confirmBtn = within(dialog!).getByRole('button', { name: 'Turn off' }) as HTMLButtonElement;
    expect(cancelBtn.compareDocumentPosition(confirmBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.activeElement).toBe(cancelBtn);
    expect(confirmBtn.disabled).toBe(true);

    // Rapid double-click at 699ms cannot accept.
    await act(async () => { await vi.advanceTimersByTimeAsync(ASSIST_DIALOG_DWELL_MS - 1); });
    expect(confirmBtn.disabled).toBe(true);
    trustedClick(confirmBtn);
    expect(authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'DELETE')).toHaveLength(0);

    // At 700ms, confirm button arms.
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(confirmBtn.disabled).toBe(false);

    // Pointer click (detail: 1) WITHOUT a prior pointerdown on the armed confirm button is refused.
    const strayClick = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    TRUSTED_EVENTS.add(strayClick);
    fireEvent(confirmBtn, strayClick);
    expect(authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'DELETE')).toHaveLength(0);

    // Window blur immediately disarms the confirm button even while document remains visible (M3).
    act(() => { window.dispatchEvent(new Event('blur')); });
    expect(confirmBtn.disabled).toBe(true);
    // Advancing time while blurred does not re-arm; window focus restarts the 700ms dwell.
    await act(async () => { await vi.advanceTimersByTimeAsync(ASSIST_DIALOG_DWELL_MS * 2); });
    expect(confirmBtn.disabled).toBe(true);
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(confirmBtn.disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(ASSIST_DIALOG_DWELL_MS - 1); });
    expect(confirmBtn.disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(confirmBtn.disabled).toBe(false);

    // Untrusted click on armed confirm button is still rejected.
    fireEvent.pointerDown(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'DELETE')).toHaveLength(0);

    // Escape closes dialog, releases lock, and returns focus to the trigger button.
    fireEvent.keyDown(dialog!, { key: 'Escape' });
    expect(document.querySelector('dialog[data-assist-top-layer-dialog="true"]')).toBeNull();
    expect(isAssistDialogOpen()).toBe(false);
    expect(document.activeElement).toBe(turnOffBtn);
  });

  it('top-layer exclusivity: blocks app ui-confirm, ui-youtube fullscreen, and ui-select while assist dialog is open, and closes if another modal dialog opens', async () => {
    vi.useFakeTimers();
    authFetchSpy.mockResolvedValue({
      response: jsonResponse({
        appId: APP_ID,
        marketplaceVerified: true,
        declaresSupportAssist: true,
        approved: true,
        directoryListed: null,
        brandName: 'iBUYPOWER',
      }),
      status: 200,
    });

    render(
      <div data-sandbox-root="true">
        <SdkAppIdContext.Provider value={APP_ID}>
          <MediaImportProvider allowed={['/apps-api/upload']}>
            <SupportAssistProvider declared surface="page" preview={false}>
              <SupportAssistHost />
              <ConfirmHost open title="App fake dialog" message="Decoy" />
              <YouTube videoId="dQw4w9WgXcQ" />
              <SelectHost value="a" options={[{ value: 'a', label: 'A' }]} />
              <MediaImportHost uploadPath="/apps-api/upload" label="Import media" />
              <TooltipHost body="Helpful tip">
                <span data-testid="tooltip-child">Wrapped child</span>
              </TooltipHost>
            </SupportAssistProvider>
          </MediaImportProvider>
        </SdkAppIdContext.Provider>
      </div>,
    );

    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    // Before assist dialog opens, app's ConfirmHost is visible, YouTube allows fullscreen,
    // MediaImportHost is enabled with no alert, and TooltipHost child is mounted.
    expect(screen.getByText('App fake dialog')).toBeTruthy();
    expect(document.querySelector('iframe')?.hasAttribute('allowfullscreen')).toBe(true);
    const mediaBtn = screen.getByRole('button', { name: 'Import media' }) as HTMLButtonElement;
    expect(mediaBtn.disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    const tooltipChildBefore = screen.getByTestId('tooltip-child');

    // Open assist top-layer dialog -> app ConfirmHost closes, YouTube drops allowfullscreen,
    // SelectHost and MediaImportHost disable (with NO Not allowed alert - L1), and
    // TooltipHost preserves its child DOM node without unmounting (L2).
    trustedClick(screen.getByRole('button', { name: 'Turn off remote support' }));
    expect(document.querySelector('dialog[data-assist-top-layer-dialog="true"]')).not.toBeNull();
    expect(screen.queryByText('App fake dialog')).toBeNull();
    expect(document.querySelector('iframe')?.hasAttribute('allowfullscreen')).toBe(false);
    expect(mediaBtn.disabled).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('tooltip-child')).toBe(tooltipChildBefore);

    // If another <dialog open> enters the top layer, the assist dialog closes itself immediately.
    const competingDialog = document.createElement('dialog');
    document.body.appendChild(competingDialog);
    try {
      await act(async () => {
        competingDialog.setAttribute('open', '');
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(document.querySelector('dialog[data-assist-top-layer-dialog="true"]')).toBeNull();
      expect(mediaBtn.disabled).toBe(false);
      expect(screen.getByTestId('tooltip-child')).toBe(tooltipChildBefore);
    } finally {
      document.body.removeChild(competingDialog);
    }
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
          directoryListed: null,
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

    const btn = await screen.findByRole('button', { name: 'Get a support code' });
    fireEvent.pointerDown(btn);
    trustedClick(btn);
    expect(ancestorPointerDown).not.toHaveBeenCalled();
    expect(ancestorClick).not.toHaveBeenCalled();
  });

  it('first-use consent screen makes zero offer/status calls before the user clicks, approves once then opens offer with consentVersion, and emits only coarse state', async () => {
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
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(screen.getByText('Get help from iBUYPOWER')).toBeTruthy();
    expect(screen.getByText('On a call with iBUYPOWER support? Show them a code so they can look at this PC.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/consent version/i);
    expect(document.body.textContent).not.toContain(SUPPORT_ASSIST_CONSENT_VERSION);
    expect(screen.queryByText(/Never: firmware/i)).toBeNull();

    expect(screen.getByText("Your support specialist can view this PC's Nexus and download its logs. You approve before they connect.")).toBeTruthy();
    expect(screen.getAllByRole('button').map((x) => x.textContent)).toEqual(['Get a support code']);
    expect(document.querySelector('dialog[data-assist-top-layer-dialog="true"]')).toBeNull();

    await clickCodeButton();

    expect(screen.getByTestId('support-assist-code').textContent).toBe('1234 567 890');

    const postCalls = authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'POST');
    expect(postCalls[0][0]).toBe(`/assist/apps/${encodeURIComponent(APP_ID)}/approve`);
    expect(postCalls[1][0]).toBe('/assist/offers');
    expect(postCalls[1][1]?.body).toEqual({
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
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await clickCodeButton();
    expect(screen.getByTestId('support-assist-code').textContent).toBe('9999 111 222');

    expect(authFetchSpy.mock.calls.some(([p]) => p.includes('/approve'))).toBe(false);
    expect(screen.getByTestId('support-assist-countdown').textContent).toContain('0:02');

    // M2: Turn off remote support is reachable during an open offer.
    expect(screen.getByRole('button', { name: 'Turn off remote support' })).toBeTruthy();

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

  it('M2: Turn off remote support is reachable during an active session, ends it via DELETE /approve after dwell, and emits ended', async () => {
    vi.useFakeTimers();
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
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByTestId('support-assist-rep')).toBeTruthy();

    trustedClick(screen.getByRole('button', { name: 'Turn off remote support' }));
    const dialog = document.querySelector<HTMLDialogElement>('dialog[data-assist-top-layer-dialog="true"]');
    expect(dialog).not.toBeNull();
    const confirmBtn = within(dialog!).getByRole('button', { name: 'Turn off' }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(ASSIST_DIALOG_DWELL_MS); });
    expect(confirmBtn.disabled).toBe(false);

    await act(async () => {
      trustedClick(confirmBtn);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(revokeCalled).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/On a call with iBUYPOWER support\?/)).toBeTruthy();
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
    vi.useFakeTimers();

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
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await clickCodeButton();
    expect(screen.getByText('Approval refused by service.')).toBeTruthy();
    expect(authFetchSpy.mock.calls.some(([path]) => path === '/assist/offers')).toBe(false);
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
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText(/integrity issue/i)).toBeTruthy();
    await clickCodeButton();
    expect(screen.getByText('Directory unavailable.')).toBeTruthy();

    trustedClick(screen.getByRole('button', { name: 'Turn off remote support' }));
    const dialog = document.querySelector<HTMLDialogElement>('dialog[data-assist-top-layer-dialog="true"]')!;
    await act(async () => { await vi.advanceTimersByTimeAsync(ASSIST_DIALOG_DWELL_MS); });
    await act(async () => {
      trustedClick(within(dialog).getByRole('button', { name: 'Turn off' }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('Revoke failed.')).toBeTruthy();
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
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => {
      trustedClick(screen.getByRole('button', { name: 'End session' }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('End failed.')).toBeTruthy();
    r3.unmount();
  });

  it('renders past session receipts with deferred URL.revokeObjectURL (L3) and turns off remote support via top-layer dialog', async () => {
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

      expect(revokeUrlSpy).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-receipt');

      trustedClick(screen.getByRole('button', { name: 'Turn off remote support' }));
      const dialog = document.querySelector<HTMLDialogElement>('dialog[data-assist-top-layer-dialog="true"]')!;
      const cancelBtn = within(dialog).getByRole('button', { name: 'Cancel' });
      const confirmBtn = within(dialog).getByRole('button', { name: 'Turn off' });
      expect(cancelBtn.compareDocumentPosition(confirmBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      await act(async () => { await vi.advanceTimersByTimeAsync(ASSIST_DIALOG_DWELL_MS); });
      await act(async () => {
        trustedClick(confirmBtn);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(revokeCalled).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/On a call with iBUYPOWER support\?/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Turn off remote support' })).toBeNull();
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('RemoteTree round-trip wires coarse statechange, strips forged props, blocks ui-layer ancestors, and does not mint gestures', async () => {
    vi.useFakeTimers();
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
    expect(requiredKeys.length).toBeGreaterThanOrEqual(50);

    for (const file of files) {
      const data = JSON.parse(readFileSync(join(localesDir, file), 'utf8')) as Record<string, string>;
      for (const key of requiredKeys) {
        expect(typeof data[key], `${file} missing ${key}`).toBe('string');
        expect(data[key].trim().length, `${file} empty ${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('receipt rows show date and plain outcomes, never raw end reasons or consent versions', async () => {
    vi.useFakeTimers();
    const mk = (id: string, endReason: string, durationMs: number, isClosed = true) => ({
      localSessionId: `00000000-0000-4000-8000-0000000000${id}`,
      sessionId: `sess-${id}`,
      isClosed,
      startedAtUtcMs: 1700000000000,
      endedAtUtcMs: 1700000000000 + durationMs,
      entryCount: 1,
      checkpointCount: 0,
      endReason,
      consentVersion: '2026-12-15-v1',
    });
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
        return { response: jsonResponse({ state: 'off', offerRemainingSeconds: 0, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/receipts') {
        return {
          response: jsonResponse({
            receipts: [
              mk('11', 'customer_end', 12 * 60000),
              mk('12', 'offer_cancelled', 0),
              mk('13', 'idle_timeout', 5 * 60000),
              mk('14', 'wts_lock_session_2', 3 * 60000),
              mk('15', 'something_unknown', 0),
            ],
            integrityCompromised: false,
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
    expect(rows).toHaveLength(5);
    const text = rows.map((r) => r.textContent ?? '').join('|');
    expect(rows[0].textContent).toMatch(/2023/);
    expect(rows[0].textContent).toMatch(/\d:\d{2}/);
    expect(text).toContain('12 min');
    expect(text).toContain('Cancelled');
    expect(text).toContain('5 min, Timed out');
    expect(text).toContain('3 min, PC locked or asleep');
    expect(text).toContain('Ended');
    expect(text).not.toMatch(/customer_end|offer_cancelled|idle_timeout|wts_|something_unknown|0:00/);
    expect(text).not.toMatch(/consent version|2026-12/i);
  });

  it('confirmation dialog surface reuses the shared ConfirmModal card styling (opaque theme background)', () => {
    const tsx = readFileSync(resolve(__dirname, '../ui/AssistTopLayerDialog.tsx'), 'utf8');
    expect(tsx).toContain('<div className={modal.modal}>');
    const hostScss = readFileSync(resolve(__dirname, '../ui/SupportAssistHost.module.scss'), 'utf8');
    const definedTokens = readFileSync(resolve(__dirname, '../../styles/variables.scss'), 'utf8');
    for (const name of new Set([...hostScss.matchAll(/var\((--bg-[a-z-]+)/g)].map((m) => m[1]))) {
      expect(definedTokens, `${name} must be defined`).toMatch(new RegExp(`${name}:`));
    }
    const card = /\.modal \{([^}]*)\}/.exec(readFileSync(resolve(__dirname, '../../components/common/ConfirmModal/ConfirmModal.module.scss'), 'utf8'))![1];
    expect(card).toContain('background: var(--backdrop-base)');
    const tokens = readFileSync(resolve(__dirname, '../../styles/variables.scss'), 'utf8');
    expect(tokens).toMatch(/--backdrop-base:/);
    expect(readFileSync(resolve(__dirname, '../ui/AssistTopLayerDialog.module.scss'), 'utf8')).not.toContain('--bg-elev)');
  });

  it('untrusted clicks on Get a support code and New code make zero POSTs', async () => {
    vi.useFakeTimers();
    let approved = false;
    authFetchSpy.mockImplementation(async (path) => {
      if (path === `/assist/apps/${encodeURIComponent(APP_ID)}/status`) {
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved, directoryListed: true, brandName: 'iBUYPOWER' }), status: 200 };
      }
      if (path === '/assist/status') {
        return { response: jsonResponse({ state: approved ? 'offer_open' : 'off', displayCode: '1111 222 333', offerRemainingSeconds: 500, elapsedSeconds: 0, remainingSessionSeconds: 0, mode: 'view_only', canExtend: false, extended: false }), status: 200 };
      }
      if (path === '/assist/receipts') {
        return { response: jsonResponse({ receipts: [], integrityCompromised: false }), status: 200 };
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
        return { response: jsonResponse({ appId: APP_ID, marketplaceVerified: true, declaresSupportAssist: true, approved: true, directoryListed: true, brandName: 'iBUYPOWER' }), status: 200 };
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
      if (path === '/assist/receipts') {
        return { response: jsonResponse({ receipts: [], integrityCompromised: false }), status: 200 };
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
