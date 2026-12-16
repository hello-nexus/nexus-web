// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UI_ELEMENTS } from '../contract/elements';
import { SdkAppIdContext } from '../appIdContext';
import { SupportAssistProvider } from '../supportAssistContext';
import { SupportAssistHost } from '../ui/SupportAssistHost';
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
    <SdkAppIdContext.Provider value={appId}>
      <SupportAssistProvider declared={declared} surface={surface} preview={preview}>
        <SupportAssistHost
          {...extraProps}
          __events={onStateChange ? { statechange: onStateChange } : undefined}
        />
      </SupportAssistProvider>
    </SdkAppIdContext.Provider>,
  );
}

describe('ui-support-assist contract and host renderer', () => {
  const authFetchSpy = vi.spyOn(serviceApi, 'authFetchWithStatus');
  const blobSpy = vi.spyOn(serviceApi, 'fetchServiceBlobWithHeaders');

  beforeEach(() => {
    vi.clearAllMocks();
    serviceApi.setActiveTransport(null);
    assistModeMock.value = false;
    authFetchSpy.mockResolvedValue({ response: jsonResponse({ ok: false }, 404), status: 404 });
    blobSpy.mockResolvedValue(null);
  });

  afterEach(() => {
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
      expect(container.innerHTML).toBe('');
      unmount();
    }
    expect(authFetchSpy).not.toHaveBeenCalled();

    assistModeMock.value = true;
    const { container: c1, unmount: u1 } = renderHost();
    expect(c1.innerHTML).toBe('');
    u1();

    assistModeMock.value = false;
    serviceApi.setActiveTransport('relay');
    const { container: c2, unmount: u2 } = renderHost();
    expect(c2.innerHTML).toBe('');
    u2();

    expect(authFetchSpy).not.toHaveBeenCalled();
  });

  it('renders nothing when service reports ineligible or unprovisioned (404)', async () => {
    const { container, unmount } = renderHost();
    await waitFor(() => expect(authFetchSpy).toHaveBeenCalledTimes(1));
    expect(container.innerHTML).toBe('');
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
      expect(r.container.innerHTML).toBe('');
      r.unmount();
    }
  });

  it('first-use consent screen makes zero offer/status calls before user clicks Show code, approves once then opens offer with consentVersion, and emits only coarse state', async () => {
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

    // Passing forged props from worker has zero effect (cannot auto-start or override brand).
    renderHost({ onStateChange: (s) => events.push(s), extraProps: { autoStart: true, brandName: 'EvilCorp' } });

    await screen.findByText(/Get remote help from iBUYPOWER/i);
    // Consent bullets from PLAN 4.8 + consent version are rendered.
    expect(screen.getByText(/Never: firmware, your files/i)).toBeTruthy();
    expect(screen.getByText(new RegExp(SUPPORT_ASSIST_CONSENT_VERSION))).toBeTruthy();
    // Before approval: zero /assist/status, /assist/offers, or /assist/receipts calls, zero worker events.
    expect(authFetchSpy.mock.calls.map((c) => c[0])).toEqual([`/assist/apps/${encodeURIComponent(APP_ID)}/status`]);
    expect(events).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Show code' }));

    await screen.findByTestId('support-assist-code');
    expect(screen.getByTestId('support-assist-code').textContent).toBe('1234 567 890');

    // Verify approve was called before offer, and offer carried consentVersion.
    const postCalls = authFetchSpy.mock.calls.filter(([, opts]) => opts?.method === 'POST');
    expect(postCalls[0][0]).toBe(`/assist/apps/${encodeURIComponent(APP_ID)}/approve`);
    expect(postCalls[1][0]).toBe('/assist/offers');
    expect(JSON.parse(String(postCalls[1][1]?.body))).toEqual({
      appId: APP_ID,
      consentVersion: SUPPORT_ASSIST_CONSENT_VERSION,
    });

    // Worker received ONLY the coarse string 'code_shown' - never the code!
    expect(events).toEqual(['code_shown']);
    expect(JSON.stringify(events)).not.toContain('1234');
    expect(JSON.stringify(events)).not.toContain('567');
  });

  it('already-approved app opens offer without calling approve again, counts down to expiry, and supports New code and Cancel', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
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
    await screen.findByRole('button', { name: 'Show code' });

    fireEvent.click(screen.getByRole('button', { name: 'Show code' }));
    await screen.findByTestId('support-assist-code');

    // Approve route was NOT called again.
    expect(authFetchSpy.mock.calls.some(([p]) => p.includes('/approve'))).toBe(false);
    expect(screen.getByTestId('support-assist-countdown').textContent).toContain('0:02');

    // Tick 2 seconds -> expired state.
    remainingOnServer = 0;
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(screen.getByText(/This support code has expired/i)).toBeTruthy();

    // New code cancels and creates a fresh offer.
    fireEvent.click(screen.getByRole('button', { name: 'New code' }));
    await screen.findByTestId('support-assist-code');

    // Cancel returns to idle and emits 'idle'.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByRole('button', { name: 'Show code' });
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

    // Never renders an Approve / Allow button.
    expect(screen.queryByRole('button', { name: /approve|allow/i })).toBeNull();
    expect(screen.queryByTestId('support-assist-rep')).toBeNull();
    // Coarse state stays 'code_shown' (not 'connected').
    expect(events).toEqual(['code_shown']);
  });

  it('active session displays rep identity, View only mode, download in progress, native extension wait, and End session', async () => {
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
    expect(screen.getByText('100 KB')).toBeTruthy();
    // Phase 1 view-only: never shows Stop changes or write grant controls.
    expect(screen.queryByText(/stop changes/i)).toBeNull();

    // Clicking Extend triggers native prompt wait notice (never an approve button).
    fireEvent.click(screen.getByRole('button', { name: 'Extend 30 min' }));
    await screen.findByTestId('support-assist-native-extend-wait');
    expect(screen.queryByRole('button', { name: /approve|allow/i })).toBeNull();

    // Clicking End session ends the session and emits 'ended'.
    fireEvent.click(screen.getByRole('button', { name: 'End session' }));
    await screen.findByTestId('support-assist-ended');

    // Worker received only coarse events, never rep name or export info.
    expect(events).toEqual(['connected', 'ended']);
    expect(JSON.stringify(events)).not.toContain('Jane');
  });

  it('renders past session receipts with export and turns off remote support via ConfirmModal (Cancel left)', async () => {
    const revokeCalled = vi.fn();
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-receipt');
    URL.revokeObjectURL = vi.fn();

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
      await screen.findByTestId('support-assist-receipt');

      // Export receipt triggers download.
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
      await waitFor(() => expect(blobSpy).toHaveBeenCalledWith(
        '/assist/receipts/00000000-0000-4000-8000-000000000099/export',
      ));

      // Turn off remote support opens ConfirmModal with Cancel on the left.
      fireEvent.click(screen.getByRole('button', { name: 'Turn off remote support' }));
      const cancelBtn = await screen.findByRole('button', { name: 'Cancel' });
      const confirmBtn = screen.getByRole('button', { name: 'Turn off' });
      // Cancel precedes Turn off in DOM order (Cancel left).
      expect(cancelBtn.compareDocumentPosition(confirmBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      fireEvent.click(confirmBtn);
      await waitFor(() => expect(revokeCalled).toHaveBeenCalledTimes(1));
      // Returns to unapproved consent screen (Turn off button gone, first-use notice shown).
      await screen.findByText(/Selecting Show code enables remote support/i);
      expect(screen.queryByRole('button', { name: 'Turn off remote support' })).toBeNull();
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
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

    const en = JSON.parse(readFileSync(join(localesDir, 'en.json'), 'utf8')) as Record<string, string>;
    const requiredKeys = Object.keys(en).filter(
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
