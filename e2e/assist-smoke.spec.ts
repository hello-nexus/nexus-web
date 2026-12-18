import { expect, test } from '@playwright/test';

const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 9400);
const REP_URL = `http://assist.localhost:${PORT}`;
const CONSOLE_URL = `http://assist-console.localhost:${PORT}`;

function assertFullAssistHeaders(headers: Record<string, string>, side: 'rep' | 'console' = 'rep') {
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  if (side === 'rep') {
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  } else {
    // Only the fixed production rep origin may frame the console, whatever Host the request used.
    expect(headers['x-frame-options']).toBeUndefined();
    expect(headers['content-security-policy']).toContain('frame-ancestors https://assist.hellonexus.com');
  }
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['cache-control']).toBe('no-store');
  expect(headers['content-security-policy']).toContain("script-src 'self'");
  expect(headers['content-security-policy']).not.toContain('unsafe-eval');
  expect(headers['content-security-policy']).not.toContain('wasm-unsafe-eval');
}

test.describe('Remote Assist Phase 1 web smoke', () => {
  test('rep entry serves strict CSP, COOP, and SRI, asks for a sign-in, and blocks non-rep paths', async ({ page, request }) => {
    const cspErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /content security policy/i.test(msg.text())) {
        cspErrors.push(msg.text());
      }
    });

    // Mock unauthenticated account refresh check
    await page.route('https://api.hellonexus.com/auth/refresh', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: 'unauthorized' }) }),
    );

    const response = await page.goto(`${REP_URL}/`, { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    assertFullAssistHeaders(response?.headers() ?? {});

    // Verify SRI on every script and stylesheet/modulepreload tag in built rep entry
    const sriChecks = await page.evaluate(() => {
      const els = [
        ...Array.from(document.querySelectorAll('script[src]')),
        ...Array.from(document.querySelectorAll('link[href]')),
      ];
      return els.map((el) => ({
        tag: el.tagName,
        url: el.getAttribute('src') ?? el.getAttribute('href'),
        integrity: el.getAttribute('integrity'),
      }));
    });
    expect(sriChecks.length).toBeGreaterThan(0);
    for (const item of sriChecks) {
      expect(item.integrity, `${item.tag} ${item.url} must have sha384 SRI`).toMatch(/^sha384-/);
    }

    await expect(page.getByRole('heading', { name: 'Nexus Remote Assist' })).toBeVisible();
    expect(cspErrors).toEqual([]);

    // H3: direct /src/assist/*/index.html and /sandbox.html must 404 with full assist headers
    for (const blockedPath of ['/src/assist/rep/index.html', '/sandbox.html', '/index.html']) {
      const blockedRes = await request.get(`${REP_URL}${blockedPath}`);
      expect(blockedRes.status(), `${blockedPath} must 404 on rep host`).toBe(404);
      assertFullAssistHeaders(blockedRes.headers());
    }
  });

  test('console entry serves strict CSP (no wildcard wss:), COOP, SRI, does nothing unframed, and blocks non-console paths', async ({ page, request }) => {
    const cspErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /content security policy/i.test(msg.text())) {
        cspErrors.push(msg.text());
      }
    });

    const response = await page.goto(`${CONSOLE_URL}/`, { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    const headers = response?.headers() ?? {};
    assertFullAssistHeaders(headers, 'console');
    expect(headers['content-security-policy']).not.toMatch(/\bwss:[\s;]/);
    expect(headers['content-security-policy']).toContain('wss://relay-assist.hellonexus.com');

    // Verify SRI on every script and stylesheet/modulepreload tag in built console entry
    const sriChecks = await page.evaluate(() => {
      const els = [
        ...Array.from(document.querySelectorAll('script[src]')),
        ...Array.from(document.querySelectorAll('link[href]')),
      ];
      return els.map((el) => ({
        tag: el.tagName,
        url: el.getAttribute('src') ?? el.getAttribute('href'),
        integrity: el.getAttribute('integrity'),
      }));
    });
    expect(sriChecks.length).toBeGreaterThan(0);
    for (const item of sriChecks) {
      expect(item.integrity, `${item.tag} ${item.url} must have sha384 SRI`).toMatch(/^sha384-/);
    }

    // Opened on its own (not framed by the rep page) the console does nothing but point back.
    await expect(page.getByRole('status')).toContainText('Open Remote Assist');
    expect(cspErrors).toEqual([]);

    // H3: direct /src/assist/*/index.html and /sandbox.html must 404 with full assist headers
    for (const blockedPath of ['/src/assist/console/index.html', '/sandbox.html', '/index.html']) {
      const blockedRes = await request.get(`${CONSOLE_URL}${blockedPath}`);
      expect(blockedRes.status(), `${blockedPath} must 404 on console host`).toBe(404);
      assertFullAssistHeaders(blockedRes.headers(), 'console');
    }
  });

  for (const width of [1021, 390]) {
    test(`connect card: the console frame blends in, fits its content and explains a refused code (${width}px)`, async ({ page }) => {
      const cspErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error' && /content security policy/i.test(msg.text())) cspErrors.push(msg.text());
      });

      // The console allows only the production rep origin as its parent, so the real server answers under those names.
      for (const host of ['assist.hellonexus.com', 'assist-console.hellonexus.com']) {
        await page.route(`https://${host}/**`, async (route) => {
          const { pathname, search } = new URL(route.request().url());
          const response = await route.fetch({
            url: `http://localhost:${PORT}${pathname}${search}`,
            headers: { ...route.request().headers(), host },
          });
          await route.fulfill({ response });
        });
      }
      const account = {
        id: 'rep-1', email: 'rep@example.com', emailVerified: true, username: 'rep',
        isPrivate: false, avatar: null, createdAt: '2026-01-01T00:00:00Z',
      };
      await page.route('https://api.hellonexus.com/**', (route) => {
        const { pathname } = new URL(route.request().url());
        const answers: Record<string, { status: number; body: unknown }> = {
          '/auth/refresh': { status: 200, body: { accessToken: 'test-token', account } },
          '/account/me': { status: 200, body: account },
          '/assist/me': { status: 200, body: { brandName: 'Test Brand', seeAllSessions: false } },
          '/assist/claims': { status: 404, body: { message: 'code not found' } },
        };
        const answer = answers[pathname] ?? { status: 404, body: {} };
        return route.fulfill({
          status: answer.status,
          contentType: 'application/json',
          headers: {
            'access-control-allow-origin': 'https://assist.hellonexus.com',
            'access-control-allow-credentials': 'true',
          },
          body: JSON.stringify(answer.body),
        });
      });

      await page.setViewportSize({ width, height: 800 });
      await page.goto('https://assist.hellonexus.com/');

      const frameElement = page.locator('iframe');
      const form = page.frameLocator('iframe');
      const codeField = form.getByRole('textbox');
      await expect(codeField).toBeVisible();

      const frame = await (await frameElement.elementHandle())!.contentFrame();
      const expectFrameFitsContent = async () => {
        await expect
          .poll(async () => {
            const content = await frame!.evaluate(() => Math.ceil(document.querySelector('main')!.getBoundingClientRect().height));
            return (await frameElement.boundingBox())!.height - content;
          })
          .toBe(0);
      };
      await expectFrameFitsContent();
      const backgrounds = await frame!.evaluate(() =>
        [document.documentElement, document.body].map((el) => getComputedStyle(el).backgroundColor),
      );
      expect(backgrounds).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);

      await codeField.fill('1234567890');
      await form.getByRole('button', { name: 'Connect' }).click();
      await expect(page.getByRole('alert')).toContainText('This code was not found or has expired. Ask the customer for a new code.');
      await expect(codeField).toBeVisible();

      const liveFrame = await (await frameElement.elementHandle())!.contentFrame();
      await liveFrame!.evaluate(() =>
        window.parent.postMessage({ type: 'nexus-assist/frame-state', state: 'active' }, 'https://assist.hellonexus.com'),
      );
      await expect.poll(() => frameElement.boundingBox()).toEqual({ x: 0, y: 0, width, height: 800 });
      expect(cspErrors).toEqual([]);
    });
  }
});
