import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize, resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { build } from 'vite';
import type { CbMessage } from '../src/assist/shared/cobrowseCodec';

// The rep's live view, built as production code and served with the console's own CSP,
// fed by events a real rrweb recorder produced from a local customer page.

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const FIXTURES = join(ROOT, 'e2e', 'fixtures', 'cobrowse');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

function consoleCsp(): string {
  const html = readFileSync(join(ROOT, 'src', 'assist', 'console', 'index.html'), 'utf8');
  const m = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html);
  if (!m) throw new Error('console CSP meta not found');
  return m[1];
}

function serve(
  roots: string[],
  extra: (url: string) => { type: string; body: Buffer | string } | null,
  headers: Record<string, string> = {},
): Promise<{ server: Server; origin: string; port: number; requests: string[] }> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    requests.push(url);
    const hit = extra(url);
    if (hit) {
      res.writeHead(200, { 'content-type': hit.type, ...headers });
      res.end(hit.body);
      return;
    }
    for (const root of roots) {
      const file = normalize(join(root, url));
      if (file.startsWith(root) && existsSync(file) && statSync(file).isFile()) {
        res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', ...headers });
        res.end(readFileSync(file));
        return;
      }
    }
    res.writeHead(404);
    res.end('not found');
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      done({ server, origin: `http://127.0.0.1:${port}`, port, requests });
    });
  });
}

const logoPng = readFileSync(join(ROOT, 'public', 'nexus-mark-color.png'));

let outDir = '';
let viewer: Awaited<ReturnType<typeof serve>>;
let strictViewer: Awaited<ReturnType<typeof serve>>;
let customer: Awaited<ReturnType<typeof serve>>;

interface Recording {
  snap: unknown[];
  muts: unknown[][];
  canvasNodeId: number;
  canvasWebp: number[];
  expected: Buffer;
  addButton: { x: number; y: number; width: number; height: number };
  blockedButton: { x: number; y: number; width: number; height: number };
  hoverButton: { x: number; y: number; width: number; height: number };
}

test.beforeAll(async () => {
  test.setTimeout(240_000);
  outDir = mkdtempSync(join(tmpdir(), 'nexus-cobrowse-e2e-'));
  await build({
    root: ROOT,
    logLevel: 'error',
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: { input: join(FIXTURES, 'harness.html') },
    },
  });
  const harnessHtml = join(outDir, 'e2e', 'fixtures', 'cobrowse', 'harness.html');
  const page = (): { type: string; body: Buffer } => ({ type: MIME['.html'], body: readFileSync(harnessHtml) });
  const withCsp = (csp: string) => ({ 'content-security-policy': csp });
  viewer = await serve(
    [outDir, join(ROOT, 'public')],
    (u) => (u === '/' ? page() : null),
    withCsp(consoleCsp()),
  );
  strictViewer = await serve(
    [outDir, join(ROOT, 'public')],
    (u) => (u === '/' ? page() : null),
    withCsp(consoleCsp().replace(" 'unsafe-inline'", '')),
  );
  customer = await serve(
    [FIXTURES, join(ROOT, 'public'), join(ROOT, 'node_modules', 'rrweb', 'dist')],
    (u) =>
      u === '/' ? { type: MIME['.html'], body: readFileSync(join(FIXTURES, 'customer.html')) }
      : u === '/rrweb.js' ? { type: MIME['.js'], body: readFileSync(join(ROOT, 'node_modules', 'rrweb', 'dist', 'rrweb.umd.min.cjs')) }
      : u === '/logo.png' ? { type: MIME['.png'], body: logoPng }
      : null,
  );
});

test.afterAll(async () => {
  for (const s of [viewer, strictViewer, customer]) await new Promise<void>((r) => s?.server.close(() => r()));
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

async function box(page: Page, sel: string) {
  const b = await page.locator(sel).boundingBox();
  if (!b) throw new Error(`no box for ${sel}`);
  return b;
}

async function record(browser: Browser): Promise<Recording> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  await page.goto(`${customer.origin}/`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const hoverButton = await box(page, '#hoverBtn');
  const addButton = await box(page, '#add');
  const blockedButton = await box(page, '#blocked');
  await page.evaluate(() => {
    const cv = document.getElementById('cv') as HTMLCanvasElement;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#d33';
    g.fillRect(10, 10, 120, 50);
  });
  await page.click('#add');
  await page.click('#add');
  await page.fill('#name', 'typed by customer');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(126 + i * 90, 285 + i * 35);
    await page.waitForTimeout(70);
  }
  await page.waitForTimeout(400);
  const events = (await page.evaluate(() => (window as unknown as { __events: unknown[] }).__events)) as Array<{ type: number }>;
  const firstInc = events.findIndex((e) => e.type === 3);
  const snap = events.slice(0, firstInc);
  const rest = events.slice(firstInc);
  const half = Math.ceil(rest.length / 2);
  const canvas = await page.evaluate(async () => {
    const cv = document.getElementById('cv') as HTMLCanvasElement;
    const mirror = (window as unknown as { rrweb: { record: { mirror: { getId(n: Node): number } } } }).rrweb.record.mirror;
    const blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), 'image/webp'));
    return { id: mirror.getId(cv), bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) };
  });
  const expected = await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 720 } });
  await ctx.close();
  return {
    snap,
    muts: [rest.slice(0, half), rest.slice(half)].filter((b) => b.length > 0),
    canvasNodeId: canvas.id,
    canvasWebp: canvas.bytes,
    expected,
    addButton,
    blockedButton,
    hoverButton,
  };
}

let recording: Recording;

async function openViewer(browser: Browser, width: number, stageHeight: number, origin = viewer.origin) {
  const ctx = await browser.newContext({ viewport: { width, height: stageHeight + 200 } });
  const page = await ctx.newPage();
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => Boolean((window as unknown as { __cb?: unknown }).__cb));
  const top = await page.evaluate(() => document.querySelector('[data-testid="cobrowse-host"]')!.parentElement!.getBoundingClientRect().top);
  await page.setViewportSize({ width, height: Math.round(stageHeight + top) });
  return { ctx, page, requests };
}

const deliver = (page: Page, msg: unknown) => page.evaluate((m) => window.__cb.deliver(m as CbMessage), msg);

async function replay(page: Page, rec: Recording, withAsset = true) {
  await deliver(page, { type: 'snap', seq: 1, viewport: { w: 1280, h: 720, dpr: 1 }, events: rec.snap });
  if (withAsset) {
    await deliver(page, { type: 'asset', hash: 'logo', mime: 'image/png', url: `${customer.origin}/logo.png`, bytes: new Uint8Array(logoPng) });
  }
  let seq = 2;
  for (const batch of rec.muts) await deliver(page, { type: 'mut', seq: seq++, events: batch });
  await deliver(page, { type: 'canvas', nodeId: rec.canvasNodeId, w: 200, h: 100, seq: 1, bytes: new Uint8Array(rec.canvasWebp) });
  await page.waitForTimeout(800);
}

async function pixelDiff(browser: Browser, a: Buffer, b: Buffer) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const result = await page.evaluate(
    async ([x, y]) => {
      const load = async (b64: string) => createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const [ia, ib] = await Promise.all([load(x), load(y)]);
      const w = Math.min(ia.width, ib.width);
      const h = Math.min(ia.height, ib.height);
      const read = (img: ImageBitmap) => {
        const c = new OffscreenCanvas(w, h);
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, w, h).data;
      };
      const da = read(ia);
      const db = read(ib);
      let bad = 0;
      for (let i = 0; i < da.length; i += 4) {
        if (Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])) > 24) bad++;
      }
      return { ratio: bad / (w * h), w, h, sizeA: [ia.width, ia.height], sizeB: [ib.width, ib.height] };
    },
    [a.toString('base64'), b.toString('base64')] as const,
  );
  await ctx.close();
  return result;
}

test.describe.configure({ mode: 'serial' });

test('a recorded event log replays to a screenshot matching the customer at the same viewport', async ({ browser }) => {
  recording = await record(browser);
  const { ctx, page } = await openViewer(browser, 1280, 720);
  await replay(page, recording);
  await page.evaluate(async () => {
    const f = document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement;
    await f.contentDocument!.fonts.ready;
  });
  await page.mouse.move(2, 2);
  const shot = await page.locator('[data-testid="cobrowse-host"]').screenshot();
  const diff = await pixelDiff(browser, recording.expected, shot);
  expect(diff.sizeB).toEqual([1280, 720]);
  // The one intended difference is the greyed rep-blocked button (about 0.9% of the pixels).
  expect(diff.ratio, `mismatch ${diff.ratio}`).toBeLessThan(0.012);
  await ctx.close();
});

test('late assets reach the image and the stylesheet background after the snapshot', async ({ browser }) => {
  const { ctx, page } = await openViewer(browser, 1280, 720);
  await replay(page, recording, false);
  const state = () =>
    page.evaluate(() => {
      const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument!;
      return { img: d.getElementById('logo')!.getAttribute('src'), bg: getComputedStyle(d.getElementById('bgimg')!).backgroundImage };
    });
  const before = await state();
  expect(before.img).toMatch(/^data:,cb-pending-/);
  expect(before.bg).not.toContain('blob:');
  await deliver(page, { type: 'asset', hash: 'logo', mime: 'image/png', url: `${customer.origin}/logo.png`, bytes: new Uint8Array(logoPng) });
  await page.waitForFunction(() => {
    const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument!;
    return d.getElementById('logo')!.getAttribute('src')?.startsWith('blob:') && getComputedStyle(d.getElementById('bgimg')!).backgroundImage.includes('blob:');
  });
  await ctx.close();
});

test('the view scales to the window and input coordinates map back exactly', async ({ browser }) => {
  const { ctx, page } = await openViewer(browser, 800, 400);
  await replay(page, recording);
  const overlay = await box(page, '[data-testid="cobrowse-overlay"]');
  // 1280x720 into 800x400 is limited by height: scale 400/720, letterboxed horizontally.
  expect(overlay.height).toBeCloseTo(400, 1);
  expect(overlay.width).toBeCloseTo(1280 * (400 / 720), 1);
  const target = recording.addButton;
  const cx = target.x + target.width / 2;
  const cy = target.y + target.height / 2;
  const scale = overlay.height / 720;
  await page.mouse.click(overlay.x + cx * scale, overlay.y + cy * scale);
  const sent = await page.evaluate(() => window.__cb.sent);
  const down = sent.find((m) => m.type === 'input' && m.input.kind === 'down');
  expect(down && down.type === 'input' ? down.input.x : -1).toBeCloseTo(cx, 0);
  expect(down && down.type === 'input' ? down.input.y : -1).toBeCloseTo(cy, 0);
  // The mapped point lands on the same control in the replayed document.
  const hit = await page.evaluate(([x, y]) => {
    const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument!;
    return d.elementFromPoint(x, y)?.id;
  }, [down && down.type === 'input' ? down.input.x! : 0, down && down.type === 'input' ? down.input.y! : 0] as const);
  expect(hit).toBe('add');
  await ctx.close();
});

test('rep controls are greyed and not operable where the customer marked them', async ({ browser }) => {
  const { ctx, page } = await openViewer(browser, 1280, 720);
  await replay(page, recording);
  const b = recording.blockedButton;
  const overlay = await box(page, '[data-testid="cobrowse-overlay"]');
  const opacity = await page.evaluate(() => {
    const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument!;
    return getComputedStyle(d.getElementById('blocked')!).opacity;
  });
  expect(Number(opacity)).toBeLessThan(0.6);
  await page.evaluate(() => (window.__cb.sent.length = 0));
  await page.mouse.move(overlay.x + b.x + b.width / 2, overlay.y + b.y + b.height / 2);
  await page.mouse.click(overlay.x + b.x + b.width / 2, overlay.y + b.y + b.height / 2);
  await expect(page.getByTestId('cobrowse-blocked-tip')).toHaveText('This control is not available in Remote Assist.');
  const sent = await page.evaluate(() => window.__cb.sent);
  expect(sent.filter((m) => m.type === 'input' && m.input.kind !== 'move')).toEqual([]);
  await page.mouse.move(overlay.x + 5, overlay.y + 5);
  await expect(page.getByTestId('cobrowse-blocked-tip')).toHaveCount(0);
  await ctx.close();
});

test('the blocked-control tip stays inside the window at every edge, wide and narrow', async ({ browser }) => {
  for (const [width, stageHeight] of [[1280, 720], [480, 270]] as const) {
    const { ctx, page } = await openViewer(browser, width, stageHeight);
    await replay(page, recording);
    // Marking the whole customer page as rep-blocked puts the tip under the pointer anywhere, corners included.
    await page.evaluate(() => {
      const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument!;
      d.documentElement.setAttribute('data-assist-no-rep', '');
    });
    const overlay = await box(page, '[data-testid="cobrowse-overlay"]');
    const vp = page.viewportSize()!;
    const corners = [
      ['top-left', overlay.x + 3, overlay.y + 3],
      ['top-right', overlay.x + overlay.width - 3, overlay.y + 3],
      ['bottom-left', overlay.x + 3, overlay.y + overlay.height - 3],
      ['bottom-right', overlay.x + overlay.width - 3, overlay.y + overlay.height - 3],
    ] as const;
    for (const [name, x, y] of corners) {
      await page.mouse.move(overlay.x + overlay.width / 2, overlay.y + overlay.height / 2);
      await page.mouse.move(x, y);
      const tip = page.getByTestId('cobrowse-blocked-tip');
      await expect(tip).toBeVisible();
      const t = (await tip.boundingBox())!;
      const where = `${width} ${name}`;
      expect(t.x, where).toBeGreaterThanOrEqual(0);
      expect(t.y, where).toBeGreaterThanOrEqual(0);
      expect(t.x + t.width, where).toBeLessThanOrEqual(vp.width);
      expect(t.y + t.height, where).toBeLessThanOrEqual(vp.height);
      const covers = t.x <= x && x <= t.x + t.width && t.y <= y && y <= t.y + t.height;
      expect(covers, `${where} tip covers the pointer`).toBe(false);
    }
    await ctx.close();
  }
});

test('the toolbar shows elapsed and remaining time and counts every second', async ({ browser }) => {
  const { ctx, page } = await openViewer(browser, 1280, 720);
  const elapsed = page.getByTestId('cobrowse-elapsed');
  await expect(page.getByTestId('cobrowse-clock')).toContainText('Elapsed');
  await expect(page.getByTestId('cobrowse-clock')).toContainText('Remaining');
  const first = await elapsed.innerText();
  await expect(elapsed).not.toHaveText(first, { timeout: 3000 });
  expect(await page.getByTestId('cobrowse-remaining').innerText()).toMatch(/^\d+:\d{2}$/);
  await ctx.close();
});

test('hover shows under the rep pointer without the replayer echoing a cursor', async ({ browser }) => {
  const { ctx, page } = await openViewer(browser, 1280, 720);
  await replay(page, recording);
  const overlay = await box(page, '[data-testid="cobrowse-overlay"]');
  const h = recording.hoverButton;
  await page.mouse.move(overlay.x + h.x + 10, overlay.y + h.y + 10);
  await page.mouse.move(overlay.x + h.x + 20, overlay.y + h.y + 12);
  await page.waitForFunction(() => {
    const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument!;
    return getComputedStyle(d.getElementById('hoverBtn')!).backgroundColor === 'rgb(59, 99, 214)';
  });
  const mouseDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('.replayer-mouse')!).display);
  expect(mouseDisplay).toBe('none');
  await ctx.close();
});

test('input, ping, key and resync messages follow the contract', async ({ browser }) => {
  const { ctx, page } = await openViewer(browser, 1280, 720);
  await replay(page, recording);
  const overlay = await box(page, '[data-testid="cobrowse-overlay"]');
  const a = recording.addButton;
  const x = overlay.x + a.x + 5;
  const y = overlay.y + a.y + 5;
  await page.evaluate(() => (window.__cb.sent.length = 0));
  await page.keyboard.down('Alt');
  await page.mouse.click(x, y);
  await page.keyboard.up('Alt');
  await page.keyboard.press('Alt+KeyP');
  await page.mouse.click(x, y);
  await page.keyboard.press('KeyA');
  await page.mouse.wheel(0, 120);
  const sent = await page.evaluate(() => window.__cb.sent);
  const pings = sent.filter((m) => m.type === 'ping');
  expect(pings, JSON.stringify(sent)).toHaveLength(2);
  const kinds = sent.filter((m) => m.type === 'input').map((m) => (m.type === 'input' ? m.input.kind : ''));
  expect(kinds).toEqual(expect.arrayContaining(['down', 'up', 'click', 'keydown', 'text', 'keyup', 'wheel']));
  // An Alt-click is a ping only: no down, up or click for it.
  expect(kinds.filter((k) => k === 'down')).toHaveLength(1);
  // A sequence gap asks the customer for a snapshot.
  await page.evaluate(() => (window.__cb.sent.length = 0));
  await deliver(page, { type: 'mut', seq: 99, events: [] });
  await page.waitForFunction(() => window.__cb.sent.some((m) => m.type === 'resync'));
  await ctx.close();
});

test('canvas frames render as images at the canvas position', async ({ browser }) => {
  const { ctx, page } = await openViewer(browser, 1280, 720);
  await replay(page, recording);
  await page.waitForFunction(() => {
    const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument!;
    return (d.getElementById('cv') as HTMLElement).style.backgroundImage.startsWith('url("blob:');
  });
  await ctx.close();
});

test('the rep makes no request other than to its own origin and nothing from the customer origin', async ({ browser }) => {
  const { ctx, page, requests } = await openViewer(browser, 1280, 720);
  customer.requests.length = 0;
  await replay(page, recording);
  await page.waitForTimeout(500);
  expect(customer.requests).toEqual([]);
  const foreign = requests.filter((u) => !u.startsWith(viewer.origin) && !u.startsWith('blob:') && !u.startsWith('data:'));
  expect(foreign).toEqual([]);
  // The fixture really does reference the customer origin, so the absence above means something.
  expect(JSON.stringify(recording.snap)).toContain(customer.origin);
  await ctx.close();
});

test('no script runs in the replay frame, whether it arrives in the stream or is forced in', async ({ browser }) => {
  const { ctx, page } = await openViewer(browser, 1280, 720);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const evil = [
    { type: 4, data: { href: 'http://x.test/', width: 1280, height: 720 } },
    {
      type: 2,
      data: {
        initialOffset: { top: 0, left: 0 },
        node: {
          type: 0, id: 1,
          childNodes: [
            { type: 2, id: 2, tagName: 'html', attributes: {}, childNodes: [
              { type: 2, id: 3, tagName: 'head', attributes: {}, childNodes: [] },
              { type: 2, id: 4, tagName: 'body', attributes: { onload: 'window.__pwn=1' }, childNodes: [
                { type: 2, id: 5, tagName: 'script', attributes: {}, childNodes: [{ type: 3, id: 6, textContent: 'window.__pwn=2; parent.__pwn=3' }] },
                { type: 2, id: 7, tagName: 'img', attributes: { src: 'http://127.0.0.1:1/x.png', onerror: 'window.__pwn=4; parent.__pwn=5' }, childNodes: [] },
                { type: 2, id: 8, tagName: 'a', attributes: { href: 'javascript:window.__pwn=6', onclick: 'window.__pwn=7' }, childNodes: [{ type: 3, id: 9, textContent: 'link' }] },
                { type: 2, id: 10, tagName: 'iframe', attributes: { srcdoc: '<script>parent.__pwn=8</script>' }, childNodes: [] },
              ] },
            ] },
          ],
        },
      },
    },
  ];
  await deliver(page, { type: 'snap', seq: 1, viewport: { w: 1280, h: 720, dpr: 1 }, events: evil });
  await page.waitForTimeout(600);
  const result = await page.evaluate(async () => {
    const iframe = document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement;
    const doc = iframe.contentDocument!;
    // Bypass the stream rewriting entirely: put the same payloads straight into the frame.
    const script = doc.createElement('script');
    script.textContent = 'window.__pwn = 9; parent.__pwn = 10;';
    doc.body.appendChild(script);
    const box = doc.createElement('div');
    box.innerHTML = '<img src="x" onerror="window.__pwn=11; parent.__pwn=12"><svg onload="parent.__pwn=13"></svg>';
    doc.body.appendChild(box);
    (box.firstChild as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 300));
    return {
      sandbox: iframe.getAttribute('sandbox'),
      consolePwn: (window as unknown as { __pwn?: number }).__pwn,
      framePwn: (iframe.contentWindow as unknown as { __pwn?: number }).__pwn,
      rendered: doc.querySelector('a')?.textContent,
      streamedHandlers: ['onload', 'onerror', 'onclick'].filter((a) => doc.querySelector(`[${a}]`) && !doc.querySelector(`[${a}]`)!.closest('div')),
    };
  });
  expect(result.rendered).toBe('link');
  expect(result.sandbox).toBe('allow-same-origin');
  expect(result.consolePwn).toBeUndefined();
  expect(result.framePwn).toBeUndefined();
  expect(result.streamedHandlers).toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('customer content cannot navigate the frame or the top page, open windows, submit forms or reach the network', async ({ browser }) => {
  const hits: string[] = [];
  const outside = await serve([], (u) => {
    hits.push(u);
    return { type: MIME['.html'], body: 'outside' };
  });
  const url = (path: string) => `${outside.origin}/${path}`;
  const { ctx, page, requests } = await openViewer(browser, 1280, 720);
  let popups = 0;
  ctx.on('page', () => { popups += 1; });

  let id = 10;
  const el = (tagName: string, attributes: Record<string, unknown>, childNodes: unknown[] = []) => ({ type: 2, id: id++, tagName, attributes, childNodes });
  const css = `@import url("${url('import.css')}"); @font-face { font-family: x; src: url("${url('f.woff2')}"); } body { font-family: x; background: url("${url('bg.png')}") }`;
  const evil = [
    { type: 4, data: { href: url('page'), width: 1280, height: 720 } },
    {
      type: 2,
      data: {
        initialOffset: { top: 0, left: 0 },
        node: { type: 0, id: 1, childNodes: [el('html', {}, [
          el('head', {}, [
            el('base', { href: outside.origin, target: '_top' }),
            el('meta', { 'http-equiv': 'refresh', content: `0;url=${url('refresh')}` }),
            el('link', { rel: 'stylesheet', href: url('sheet.css') }),
            el('link', { rel: 'preload', as: 'image', href: url('preload.png') }),
            el('link', { rel: 'dns-prefetch', href: outside.origin }),
            el('style', {}, [{ type: 3, id: id++, isStyle: true, textContent: css }]),
          ]),
          el('body', {}, [
            el('a', { id: 'self', href: url('self') }, [{ type: 3, id: id++, textContent: 'self' }]),
            el('a', { id: 'top', href: url('top'), target: '_top' }, [{ type: 3, id: id++, textContent: 'top' }]),
            el('a', { id: 'blank', href: url('blank'), target: '_blank', ping: url('ping') }, [{ type: 3, id: id++, textContent: 'blank' }]),
            el('form', { action: url('form'), target: '_top' }, [el('button', { id: 'send', formaction: url('formaction') })]),
            el('img', { src: url('img.png'), srcset: `${url('img2.png')} 2x` }),
            el('iframe', { src: url('frame') }),
            el('object', { data: url('object') }),
            el('embed', { src: url('embed') }),
            el('video', { src: url('video.mp4'), poster: url('poster.png'), autoplay: 'autoplay' }),
            el('audio', { src: url('audio.mp3'), autoplay: 'autoplay' }),
          ]),
        ])] },
      },
    },
  ];
  await deliver(page, { type: 'snap', seq: 1, viewport: { w: 1280, h: 720, dpr: 1 }, events: evil });
  await page.waitForTimeout(600);
  const before = page.url();

  // The rep clicks and presses Enter over every link and button of the customer's page.
  const overlay = await box(page, '[data-testid="cobrowse-overlay"]');
  for (const target of ['self', 'top', 'blank', 'send']) {
    const at = await page.evaluate((sel) => {
      const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument!;
      const r = d.getElementById(sel)!.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, target);
    await page.mouse.click(overlay.x + at.x, overlay.y + at.y);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(300);
  const replayed = await page.evaluate(() => {
    const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument;
    return d?.getElementById('self')?.textContent;
  });
  expect(replayed).toBe('self');

  // The same payloads placed straight into the frame, past the stream rewriting.
  await page.evaluate((origin) => {
    const d = (document.querySelector('[data-testid="cobrowse-host"] iframe') as HTMLIFrameElement).contentDocument!;
    const holder = d.createElement('div');
    holder.innerHTML = `
      <meta http-equiv="refresh" content="0;url=${origin}/raw-refresh">
      <link rel="stylesheet" href="${origin}/raw.css">
      <style>.raw { background: url("${origin}/raw-bg.png") }</style><div class="raw">x</div>
      <img src="${origin}/raw.png"><iframe src="${origin}/raw-frame"></iframe>
      <object data="${origin}/raw-object"></object><video src="${origin}/raw.mp4" autoplay></video>
      <a id="rawTop" href="${origin}/raw-top" target="_top">t</a>
      <a id="rawBlank" href="${origin}/raw-blank" target="_blank" ping="${origin}/raw-ping">b</a>
      <form id="rawForm" action="${origin}/raw-form" target="_top"><button id="rawSend">s</button></form>`;
    d.body.appendChild(holder);
    for (const name of ['rawTop', 'rawBlank', 'rawSend']) d.getElementById(name)!.click();
  }, outside.origin);
  await page.waitForTimeout(800);

  expect(page.url()).toBe(before);
  expect(popups).toBe(0);
  expect(hits).toEqual([]);
  expect(outside.requests).toEqual([]);
  const foreign = requests.filter((u) => !u.startsWith(viewer.origin) && !/^(?:blob|data):/.test(u));
  expect(foreign.filter((u) => !u.startsWith(outside.origin))).toEqual([]);
  await ctx.close();
  await new Promise<void>((r) => outside.server.close(() => r()));
});

test('the console CSP is why styles need inline permission in the replay frame', async ({ browser }) => {
  const csp = consoleCsp();
  expect(csp).toContain("img-src blob: data:");
  expect(csp).not.toMatch(/media-src|frame-src/);
  const strict = await openViewer(browser, 1280, 720, strictViewer.origin);
  await replay(strict.page, recording);
  await strict.page.mouse.move(2, 2);
  const shot = await strict.page.locator('[data-testid="cobrowse-host"]').screenshot();
  const diff = await pixelDiff(browser, recording.expected, shot);
  expect(diff.ratio).toBeGreaterThan(0.02);
  await strict.ctx.close();
});
