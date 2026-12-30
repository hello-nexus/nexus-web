import { test, expect } from '@playwright/test';
import { rendererBootScript } from '../src/sandbox/workerBoot';

// The opaque sandbox worker must be a secure context (WebCrypto, randomUUID)
// while its origin stays null and the dashboard origin stays unreachable.
// Chromium makes a blob:null worker non-secure, which only a real browser shows.

const PROBE = `
const out = { origin: self.origin, secure: self.isSecureContext, subtle: typeof crypto.subtle, uuid: typeof crypto.randomUUID };
try {
  await crypto.subtle.importKey('raw', new Uint8Array(32), 'HKDF', false, ['deriveKey']);
  out.importKey = 'ok';
} catch (e) { out.importKey = 'error:' + e.message; }
const attempt = async (url) => { try { const r = await fetch(url); return 'status:' + r.status; } catch (e) { return e.name; } };
// /cors-open.mjs allows any origin, so a block there is the CSP, not CORS.
out.dashboardFetch = typeof fetch === 'function' ? await attempt(DASHBOARD + '/cors-open.mjs') : 'no-fetch';
try { await import(DASHBOARD + '/cors-open.mjs'); out.dashboardImport = 'ok'; } catch (e) { out.dashboardImport = e.name; }
self.postMessage({ probe: out });
`;

type Probe = {
  origin: string; secure: boolean; subtle: string; uuid: string; importKey: string;
  dashboardFetch: string; dashboardImport: string;
};

async function probeSandbox(page: import('@playwright/test').Page, bootPrefix: string): Promise<Probe> {
  return page.evaluate(async ({ bootPrefix, probe }) => {
    const create = (window as unknown as { __createSandboxWorker: typeof import('../src/sandbox/opaqueWorker').createSandboxWorker }).__createSandboxWorker;
    const src = `const DASHBOARD = ${JSON.stringify(location.origin)};\n${probe}`;
    const worker = create({ name: 'probe', bootPrefix, modules: [new Blob([src], { type: 'text/javascript' })], errorMsgType: 'probe-error' });
    return new Promise<Probe>((resolve, reject) => {
      worker.addEventListener('message', (ev: MessageEvent) => {
        const d = ev.data as { probe?: Probe; type?: string; message?: string };
        if (d?.probe) { worker.terminate(); resolve(d.probe); } else if (d?.type === 'probe-error') reject(new Error(d.message));
      });
      worker.addEventListener('error', (ev) => reject(new Error(ev.message)));
    });
  }, { bootPrefix, probe: PROBE });
}

for (const [label, prefix] of [['no boot prefix', ''], ['renderer boot prefix', rendererBootScript()]] as const) {
  test(`sandbox worker (${label}) is a secure context with a null origin and no dashboard access`, async ({ page }) => {
    await page.goto('/');
    const r = await probeSandbox(page, prefix);
    expect(r.origin).toBe('null');
    expect(r.secure).toBe(true);
    expect(r.subtle).toBe('object');
    expect(r.uuid).toBe('function');
    expect(r.importKey).toBe('ok');
    expect(r.dashboardFetch).toBe('TypeError');
    expect(r.dashboardImport).toBe('TypeError');
  });
}

test('a Canvas widget renders end to end: threads UI, OffscreenCanvas transfer, WebCrypto in the renderer', async ({ page }) => {
  await page.goto('/?entry=/widgets/com.hellonexus.canvasprobe/widget.mjs&id=com.hellonexus.canvasprobe&w=240&h=240&listed=1');
  await expect(page.getByText(/"crypto"/)).toBeVisible({ timeout: 15_000 });
  const report = JSON.parse(await page.getByText(/"crypto"/).innerText()) as { secure: boolean; origin: string; crypto: string };
  expect(report).toEqual({ secure: true, origin: 'null', crypto: 'nexus' });

  // The host canvas shows the renderer's frame.
  const canvas = page.locator('.cell canvas');
  await expect(canvas).toHaveCount(1);
  await expect.poll(async () => canvas.evaluate((el: HTMLCanvasElement) => {
    const probe = document.createElement('canvas');
    probe.width = 1; probe.height = 1;
    const g = probe.getContext('2d')!;
    g.drawImage(el, el.width / 2, el.height / 2, 1, 1, 0, 0, 1, 1);
    return Array.from(g.getImageData(0, 0, 1, 1).data);
  }), { timeout: 10_000 }).toEqual([0, 255, 0, 255]);
});
