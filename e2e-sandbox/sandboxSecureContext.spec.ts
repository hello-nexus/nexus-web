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

/** RGBA at a point of the page as rendered, frames included (the page cannot read a frame's canvas). */
async function pixelAt(page: import('@playwright/test').Page, x: number, y: number): Promise<number[]> {
  const png = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const g = document.createElement('canvas').getContext('2d')!;
    g.drawImage(img, 0, 0);
    return Array.from(g.getImageData(0, 0, 1, 1).data);
  }, png);
}

async function centerOf(locator: import('@playwright/test').Locator): Promise<{ x: number; y: number }> {
  const box = (await locator.boundingBox())!;
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

async function expectCanvasWidget(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/?entry=/widgets/com.hellonexus.canvasprobe/widget.mjs&id=com.hellonexus.canvasprobe&w=240&h=240&listed=1');
  await expect(page.getByText(/"crypto"/)).toBeVisible({ timeout: 15_000 });
  const report = JSON.parse(await page.getByText(/"crypto"/).innerText()) as { secure: boolean; origin: string; crypto: string };
  expect(report).toEqual({ secure: true, origin: 'null', crypto: 'nexus' });
  const at = await centerOf(page.locator('.cell'));
  await expect.poll(() => pixelAt(page, at.x, at.y), { timeout: 10_000 }).toEqual([0, 255, 0, 255]);
  // A killed sandbox process takes its frames with it, the widget worker's too.
  const sandboxes = page.frames().filter((f) => f.url().endsWith('/sandbox.html'));
  expect(sandboxes.length).toBeGreaterThan(0);
  for (const f of sandboxes) expect(await f.evaluate(() => self.origin)).toBe('null');
}

// Chromium gives a sandboxed frame its own process under site isolation (desktop Chrome,
// WebView2), where a transferred page canvas kills the frame: the frame draws on its own canvas.
test('a Canvas widget renders end to end: threads UI, frame canvas, WebCrypto in the renderer', async ({ page }) => {
  await expectCanvasWidget(page);
  await expect(page.locator('.cell canvas')).toHaveCount(0);
  await expect(page.locator('.cell iframe[sandbox="allow-scripts"]')).toHaveCount(1);
});

test('without moveBefore a Canvas widget draws on a transferred page canvas', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'the page canvas path needs the frame in the page process');
  await page.addInitScript(() => { delete (Element.prototype as { moveBefore?: unknown }).moveBefore; });
  await expectCanvasWidget(page);
  await expect(page.locator('.cell canvas')).toHaveCount(1);
});

test('the frame canvas fills its host and leaves undrawn pixels transparent', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'probe-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:200px;height:100px;background:rgb(10,20,200)';
    document.body.appendChild(host);
    const create = (window as unknown as { __createSandboxWorker: typeof import('../src/sandbox/opaqueWorker').createSandboxWorker }).__createSandboxWorker;
    const src = `self.onmessage = (e) => {
      const c = e.data.canvas;
      c.width = 200; c.height = 100;
      const g = c.getContext('2d');
      g.fillStyle = '#00ff00';
      g.fillRect(0, 0, 100, 100);
      self.postMessage({ drawn: true });
    };
    self.postMessage({ booted: true });`;
    const worker = create({ name: 'frame-probe', bootPrefix: '', modules: [new Blob([src], { type: 'text/javascript' })], errorMsgType: 'probe-error', canvasHost: host });
    worker.addEventListener('message', (ev: MessageEvent) => {
      if ((ev.data as { booted?: boolean })?.booted) worker.postWithFrameCanvas({});
    });
  });
  await expect.poll(() => pixelAt(page, 50, 50), { timeout: 10_000 }).toEqual([0, 255, 0, 255]);
  expect(await pixelAt(page, 150, 50)).toEqual([10, 20, 200, 255]);
});
