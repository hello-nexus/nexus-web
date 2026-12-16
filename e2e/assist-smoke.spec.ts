import { expect, test } from '@playwright/test';

const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 9400);
const REP_URL = `http://assist.localhost:${PORT}`;
const CONSOLE_URL = `http://console.assist.localhost:${PORT}`;

test.describe('Remote Assist Phase 1 web smoke', () => {
  test('rep entry serves strict CSP and COOP headers, scrubs prefilled bind_id, and shows sign-in', async ({ page }) => {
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

    const response = await page.goto(`${REP_URL}/?bind_id=injected-evil-bind#locator_4=1234`, {
      waitUntil: 'domcontentloaded',
    });
    expect(response?.status()).toBe(200);

    const headers = response?.headers() ?? {};
    expect(headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['content-security-policy']).toContain("script-src 'self'");
    expect(headers['content-security-policy']).not.toContain('unsafe-eval');
    expect(headers['content-security-policy']).not.toContain('wasm-unsafe-eval');

    await expect(page.getByRole('heading', { name: 'Nexus Remote Assist' })).toBeVisible();
    // Prefilled query/hash MUST have been scrubbed from URL
    expect(page.url()).toBe(`${REP_URL}/`);
    expect(cspErrors).toEqual([]);
  });

  test('console entry serves strict CSP and COOP headers and fails closed without pinned K_dir keys', async ({ page }) => {
    const cspErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /content security policy/i.test(msg.text())) {
        cspErrors.push(msg.text());
      }
    });

    await page.route('https://api.hellonexus.com/assist/directory', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'unavailable' }) }),
    );

    const response = await page.goto(`${CONSOLE_URL}/`, { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);

    const headers = response?.headers() ?? {};
    expect(headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['content-security-policy']).toContain("script-src 'self'");
    expect(headers['content-security-policy']).not.toContain('unsafe-eval');
    expect(headers['content-security-policy']).not.toContain('wasm-unsafe-eval');

    await expect(page.getByRole('heading', { name: 'Nexus Remote Assist Console' })).toBeVisible();
    await expect(page.getByRole('alert')).toBeVisible();
    expect(cspErrors).toEqual([]);
  });
});
