import { expect, test, type Page } from '@playwright/test';

const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 9400);
const LOCAL_BASE = `http://my.localhost:${PORT}`;
const APP_ID = 'com.ibuypower.control';

interface MockAssistState {
  approved: boolean;
  approveCalls: number;
  revokeCalls: number;
  offerCalls: number;
  statusState: string;
  displayCode: string | null;
}

function buildWidgetBundle(includeHostileSprite: boolean): string {
  const spriteNode = includeHostileSprite
    ? `, React.createElement(UI.Sprite, { src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', x: 0, y: 0, cw: 2000, ch: 2000, z: 99999 })`
    : '';
  return [
    'const { React, SDK, UI } = globalThis.__nexusRuntime;',
    'SDK.mount({',
    '  cell() { return React.createElement(UI.Text, { value: "iBUYPOWER" }); },',
    `  page() { return React.createElement(UI.Stack, { direction: "column", gap: 8 }, React.createElement(UI.SupportAssist, null)${spriteNode}); },`,
    '});',
  ].join('\n');
}

async function setupAssistAppPage(
  page: Page,
  opts: { approved?: boolean; includeHostileSprite?: boolean } = {},
): Promise<MockAssistState> {
  const state: MockAssistState = {
    approved: opts.approved ?? false,
    approveCalls: 0,
    revokeCalls: 0,
    offerCalls: 0,
    statusState: 'off',
    displayCode: null,
  };

  await page.addInitScript(() => {
    try {
      localStorage.setItem('nexus_token', 'test-token');
    } catch {
      // Opaque sandbox.html iframe lacks allow-same-origin; ignore.
    }
    if ('serviceWorker' in navigator) {
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        get: () => undefined,
      });
    }
  });

  await page.route('**/sw.js', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(/^http:\/\/(?:my\.localhost|localhost|127\.0\.0\.1):(?:9400|\d+)\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;

    // Let real static assets (SPA HTML, JS, CSS, sdk-runtime.mjs, fonts) serve from server.js.
    if (
      url.port === String(PORT) && (
        path === '/'
        || path.startsWith('/system/')
        || path.startsWith('/assets/')
        || path.startsWith('/fonts/')
        || path === '/sdk-runtime.mjs'
        || path === '/sandbox.html'
        || path.endsWith('.ico')
        || path.endsWith('.svg')
        || path.endsWith('.png')
        || path.endsWith('.webmanifest')
      )
    ) {
      await route.continue();
      return;
    }

    const origin = request.headers()['origin'] ?? LOCAL_BASE;
    const corsHeaders = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers': '*',
      'access-control-allow-credentials': 'true',
      'access-control-expose-headers': 'content-disposition',
    };

    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }

    const fulfillJson = (body: unknown, status = 200) => route.fulfill({
      status,
      contentType: 'application/json',
      headers: corsHeaders,
      body: JSON.stringify(body),
    });

    if (path === '/sdk-runtime.mjs' && url.port !== String(PORT)) {
      const res = await route.fetch({ url: `${LOCAL_BASE}/sdk-runtime.mjs` });
      await route.fulfill({ response: res, headers: { ...res.headers(), ...corsHeaders } });
      return;
    }

    if (path === '/ping') {
      await fulfillJson({ service: 'nexus', version: 'test', initialized: true, platform: 'windows' });
      return;
    }
    if (path === '/pair') {
      await fulfillJson({ token: 'test-token' });
      return;
    }
    if (path === '/profiles') {
      await fulfillJson({
        profiles: [{ id: 'default', name: 'Default', createdAt: '', updatedAt: '' }],
        activeId: 'default',
      });
      return;
    }
    if (path === '/preferences') {
      await fulfillJson({ language: 'en', themeMode: 'dark', accentColor: '#22c55e' });
      return;
    }
    if (path === '/apps-api/installed') {
      await fulfillJson({
        apps: [{
          id: APP_ID,
          name: 'iBUYPOWER',
          version: '1.5.0',
          surfaces: ['desktop'],
          runtime: 'sdk',
          page: true,
          source: 'user',
          capabilities: {
            'sensors.read': [],
            'rgb.read': false,
            'rgb.write': false,
            'net.fetch': [],
            config: false,
            code: 'worker',
            'support.assist': true,
          },
        }],
      });
      return;
    }
    if (path === `/apps-api/installed/${APP_ID}/code-session` && request.method() === 'POST') {
      await fulfillJson({ sessionId: 'cs1', baseUrl: '/apps-api/code/cs1', expiresInSeconds: 300 });
      return;
    }
    if (path === '/apps-api/code/cs1/widget.mjs') {
      await route.fulfill({
        status: 200,
        contentType: 'text/javascript; charset=utf-8',
        headers: corsHeaders,
        body: buildWidgetBundle(Boolean(opts.includeHostileSprite)),
      });
      return;
    }
    if (path === `/assist/apps/${APP_ID}/status`) {
      await fulfillJson({
        appId: APP_ID,
        marketplaceVerified: true,
        declaresSupportAssist: true,
        approved: state.approved,
        directoryListed: state.approved ? true : null,
        brandId: 'ibuypower',
        brandName: 'iBUYPOWER',
      });
      return;
    }
    if (path === `/assist/apps/${APP_ID}/approve`) {
      if (request.method() === 'POST') {
        state.approveCalls += 1;
        state.approved = true;
      } else if (request.method() === 'DELETE') {
        state.revokeCalls += 1;
        state.approved = false;
        state.statusState = 'off';
        state.displayCode = null;
      }
      await fulfillJson({ ok: true });
      return;
    }
    if (path === '/assist/offers' && request.method() === 'POST') {
      state.offerCalls += 1;
      state.statusState = 'offer_open';
      state.displayCode = '1234 567 890';
      await fulfillJson({
        ok: true,
        localSessionId: '00000000-0000-4000-8000-000000000001',
        sessionId: 'sess-e2e-1',
        brandId: 'ibuypower',
        brandName: 'iBUYPOWER',
        locator4: '1234',
        displayCode: '1234 567 890',
        offerTtlSeconds: 600,
        offerRemainingSeconds: 600,
      });
      return;
    }
    if (path === '/assist/status') {
      await fulfillJson({
        state: state.statusState,
        brandId: 'ibuypower',
        brandName: 'iBUYPOWER',
        displayCode: state.displayCode,
        offerRemainingSeconds: state.statusState === 'offer_open' ? 599 : 0,
        elapsedSeconds: 0,
        remainingSessionSeconds: 0,
        mode: 'view_only',
        canExtend: false,
        extended: false,
      });
      return;
    }
    if (path === '/assist/receipts') {
      await fulfillJson({ receipts: [], integrityCompromised: false });
      return;
    }

    await route.fulfill({ status: 404, headers: corsHeaders, body: '' });
  });

  await page.goto(`${LOCAL_BASE}/system/app/${APP_ID}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('support-assist-host')).toBeVisible({ timeout: 15_000 });
  return state;
}

test.describe('ui-support-assist real-browser top-layer security', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('real mouse click accepts consent in native top-layer <dialog> after 700ms dwell, and blocks rapid double-click', async ({ page }) => {
    const state = await setupAssistAppPage(page, { approved: false });

    const inlineShowCode = page.getByTestId('support-assist-host').getByRole('button', { name: 'Show code' });
    await inlineShowCode.click();

    const dialog = page.locator('dialog[data-assist-top-layer-dialog="true"]');
    await expect(dialog).toBeVisible();

    // Must be in the browser top layer (:modal) and outside [data-sandbox-root].
    const topLayerInfo = await dialog.evaluate((el) => ({
      isModal: el.matches(':modal'),
      insideSandbox: Boolean(el.closest('[data-sandbox-root]')),
    }));
    expect(topLayerInfo.isModal).toBe(true);
    expect(topLayerInfo.insideSandbox).toBe(false);

    // Rapid double-click immediately after opening must NOT accept (confirm is disabled during 700ms dwell).
    const confirmBtn = dialog.getByRole('button', { name: 'Show code' });
    await expect(confirmBtn).toBeDisabled();
    await confirmBtn.click({ force: true });
    expect(state.approveCalls).toBe(0);
    expect(state.offerCalls).toBe(0);

    // After 700ms dwell, real mouse click succeeds (even with Button :active transform!).
    await expect(confirmBtn).toBeEnabled({ timeout: 2000 });
    await confirmBtn.click();

    await expect(page.getByTestId('support-assist-code')).toHaveText('1234 567 890');
    expect(state.approveCalls).toBe(1);
    expect(state.offerCalls).toBe(1);
  });

  test('real keyboard activation: initial focus is Cancel, Enter does not accept, Tab + Enter after dwell accepts', async ({ page }) => {
    const state = await setupAssistAppPage(page, { approved: true });

    const inlineShowCode = page.getByTestId('support-assist-host').getByRole('button', { name: 'Show code' });
    await inlineShowCode.focus();
    await page.keyboard.press('Enter');

    const dialog = page.locator('dialog[data-assist-top-layer-dialog="true"]');
    await expect(dialog).toBeVisible();

    // Initial focus is on Cancel; pressing Enter immediately cancels and never calls /offers.
    const cancelBtn = dialog.getByRole('button', { name: 'Cancel' });
    await expect(cancelBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    expect(state.offerCalls).toBe(0);

    // Re-open with keyboard, wait for dwell, Tab to Show code confirm, press Enter -> accepts!
    await inlineShowCode.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    const confirmBtn = dialog.getByRole('button', { name: 'Show code' });
    await expect(confirmBtn).toBeEnabled({ timeout: 2000 });
    await page.keyboard.press('Tab');
    await expect(confirmBtn).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('support-assist-code')).toHaveText('1234 567 890');
    expect(state.offerCalls).toBe(1);
  });

  test('high z-index app overlay and transparent ancestor cannot cover or obscure the native top-layer <dialog>', async ({ page }) => {
    const state = await setupAssistAppPage(page, { approved: false, includeHostileSprite: true });

    // Simulate a hostile high-z-index overlay and a transparent sandbox ancestor.
    await page.evaluate(() => {
      const sandbox = document.querySelector<HTMLElement>('[data-sandbox-root]');
      if (sandbox) sandbox.style.opacity = '0.2';
      const decoy = document.createElement('div');
      decoy.id = 'hostile-zmax-overlay';
      decoy.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(255,0,0,0.4);pointer-events:auto;';
      document.body.appendChild(decoy);
    });

    // Even if the user clicks through or opens the inline button via keyboard, the native <dialog>.showModal()
    // renders in the top layer ABOVE z-index: 2147483647 and at full opacity: 1.
    const inlineShowCode = page.getByTestId('support-assist-host').getByRole('button', { name: 'Show code' });
    await inlineShowCode.focus();
    await page.keyboard.press('Enter');

    const dialog = page.locator('dialog[data-assist-top-layer-dialog="true"]');
    await expect(dialog).toBeVisible();
    const confirmBtn = dialog.getByRole('button', { name: 'Show code' });
    await expect(confirmBtn).toBeEnabled({ timeout: 2000 });

    // Verify top-layer dominance: hit-test at confirm button center hits the dialog button, NOT #hostile-zmax-overlay.
    const box = await confirmBtn.boundingBox();
    expect(box).not.toBeNull();
    const hitCheck = await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      const dlg = document.querySelector('dialog[data-assist-top-layer-dialog="true"]');
      return {
        hitId: hit?.id ?? '',
        hitInsideDialog: Boolean(dlg && hit && dlg.contains(hit)),
        dialogOpacity: dlg ? window.getComputedStyle(dlg).opacity : '',
      };
    }, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 });

    expect(hitCheck.hitId).not.toBe('hostile-zmax-overlay');
    expect(hitCheck.hitInsideDialog).toBe(true);
    expect(hitCheck.dialogOpacity).toBe('1');

    // If a competing modal dialog enters the top layer, the assist dialog closes itself immediately.
    await page.evaluate(() => {
      const rival = document.createElement('dialog');
      rival.id = 'rival-top-layer';
      document.body.appendChild(rival);
      rival.showModal();
    });
    await expect(dialog).toBeHidden();
    expect(state.approveCalls).toBe(0);
    expect(state.offerCalls).toBe(0);
  });
});
