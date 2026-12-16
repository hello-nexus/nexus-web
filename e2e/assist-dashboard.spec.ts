import { expect, test } from '@playwright/test';

const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 9400);
const REP_URL = `http://assist.localhost:${PORT}`;
const CONSOLE_URL = `http://console.assist.localhost:${PORT}`;

test.describe('Remote Assist view-only dashboard smoke', () => {
  test('serves assist-dashboard manifest, bundle, and stylesheet only on console host and mounts with zero escapes or 404s', async ({ page, request }) => {
    // Manifest, entry JS, and stylesheet must all be 200 on console host and 404 on rep host.
    const manifestRes = await request.get(`${CONSOLE_URL}/assist-dashboard/manifest.json`);
    expect(manifestRes.status()).toBe(200);
    expect(manifestRes.headers()['cross-origin-opener-policy']).toBe('same-origin');
    const manifest = (await manifestRes.json()) as { entry: string; css: string; files: string[] };
    expect(manifest.entry).toBe('/assist-dashboard/assist-dashboard.js');
    expect(manifest.css).toBe('/assist-dashboard/assist-dashboard.css');
    expect(manifest.files).toContain(manifest.entry);
    expect(manifest.files).toContain(manifest.css);

    const consoleCssRes = await request.get(`${CONSOLE_URL}${manifest.css}`);
    expect(consoleCssRes.status()).toBe(200);

    const consoleBundleRes = await request.get(`${CONSOLE_URL}${manifest.entry}`);
    expect(consoleBundleRes.status()).toBe(200);
    expect(consoleBundleRes.headers()['cross-origin-opener-policy']).toBe('same-origin');

    const repBundleRes = await request.get(`${REP_URL}/assist-dashboard/assist-dashboard.js`);
    expect(repBundleRes.status()).toBe(404);

    // Track all network requests and HTTP >= 400 responses while mounting.
    const failedResponses: Array<{ url: string; status: number }> = [];
    const postMountRequests: string[] = [];
    let trackingPostMount = false;

    page.on('request', (req) => {
      if (trackingPostMount) {
        postMountRequests.push(req.url());
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push({ url: res.url(), status: res.status() });
      }
    });

    await page.goto(`${CONSOLE_URL}/`, { waitUntil: 'domcontentloaded' });

    // Load manifest.json + inject stylesheet + import entry just like createLocalAssistDashboardLoader.
    const cssLoaded = await page.evaluate(async () => {
      const mRes = await fetch('/assist-dashboard/manifest.json', { cache: 'no-store' });
      if (!mRes.ok) throw new Error(`manifest fetch failed: ${mRes.status}`);
      const m = (await mRes.json()) as { entry: string; css: string };

      await new Promise<void>((resolve, reject) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = m.css;
        link.setAttribute('data-assist-dashboard-css', m.css);
        link.onload = () => resolve();
        link.onerror = () => reject(new Error(`CSS failed to load: ${m.css}`));
        document.head.appendChild(link);
      });

      const mod = await import(/* @vite-ignore */ m.entry);
      if (typeof mod.mount !== 'function') {
        throw new Error('assist-dashboard.js does not export mount()');
      }
      (window as unknown as Record<string, unknown>).__assistMod = mod;
      return { entry: m.entry, css: m.css };
    });

    expect(cssLoaded.css).toBe(manifest.css);
    trackingPostMount = true;

    const mountResult = await page.evaluate(async () => {
      const escapedFetches: string[] = [];
      const escapedSockets: string[] = [];
      const viewPaths: string[] = [];
      const mod = (window as unknown as Record<string, { mount: (...args: unknown[]) => { unmount: () => void } }>).__assistMod;

      // Stub global fetch and WebSocket to throw on any network escape after mount.
      window.fetch = ((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        escapedFetches.push(url);
        throw new Error(`Unexpected fetch escape: ${url}`);
      }) as typeof fetch;

      window.WebSocket = class BlockedWebSocket {
        constructor(url: string | URL) {
          escapedSockets.push(String(url));
          throw new Error(`Unexpected WebSocket escape: ${String(url)}`);
        }
      } as unknown as typeof WebSocket;

      const host = document.createElement('div');
      host.id = 'assist-smoke-host';
      host.style.position = 'fixed';
      host.style.inset = '0';
      host.style.zIndex = '9999';
      document.body.appendChild(host);

      const fakeTransport = {
        sessionId: '33333333-3333-4333-8333-333333333333',
        brandId: 'ibuypower',
        brandName: 'iBUYPOWER',
        webCommit: 'c'.repeat(40),
        bundleIntegrityDigest: 'sha384-smoke',
        getGrantState: () => ({
          granted: false,
          grantEpoch: 0,
          changeChallengeId: null,
          lastChangeSeq: 0,
          cooldownRetryAfterSec: null,
        }),
        requestView: async (req: { method: string; path: string }) => {
          viewPaths.push(req.path);
          const clean = req.path.split('?')[0];
          if (clean === '/ping') {
            return {
              id: viewPaths.length,
              status: 200,
              body: JSON.stringify({ service: 'nexus', version: '2.4.0', initialized: true, platform: 'windows' }),
              contentType: 'application/json',
            };
          }
          if (clean === '/profiles') {
            return {
              id: viewPaths.length,
              status: 200,
              body: JSON.stringify({ profiles: [{ id: 'p1', name: 'Default' }], activeId: 'p1' }),
              contentType: 'application/json',
            };
          }
          if (clean === '/diagnostics/alerts') {
            return {
              id: viewPaths.length,
              status: 200,
              body: JSON.stringify({ rules: [], history: [] }),
              contentType: 'application/json',
            };
          }
          if (clean === '/apps-api/installed' || clean === '/devices' || clean === '/devices/all' || clean === '/devices/curated' || clean === '/displays') {
            return {
              id: viewPaths.length,
              status: 200,
              body: JSON.stringify([]),
              contentType: 'application/json',
            };
          }
          return {
            id: viewPaths.length,
            status: 404,
            body: JSON.stringify({ error: 'not_found' }),
            contentType: 'application/json',
          };
        },
        requestChange: async () => {
          throw new Error('requestChange must not be called in view-only mode');
        },
        requestWriteGrant: async () => undefined,
        downloadExport: async () => {
          throw new Error('Export rejected by host (HTTP 501): {"error":"chunked_export_not_implemented"}');
        },
        sendLiveFrame: async () => undefined,
        onLiveMessage: () => () => undefined,
        onGrantStateChange: () => () => undefined,
        endSession: async () => undefined,
      };

      const handle = mod.mount(host, fakeTransport, {
        sessionId: '33333333-3333-4333-8333-333333333333',
        brandId: 'ibuypower',
        brandName: 'iBUYPOWER',
        reportedManufacturer: 'iBUYPOWER',
        reportedModel: 'Y70 Touch Infinite',
        proofLevel: 1,
        webCommit: 'c'.repeat(40),
        serviceVersion: '2.4.0',
      });

      (window as unknown as Record<string, unknown>).__assistSmoke = {
        escapedFetches,
        escapedSockets,
        viewPaths,
        unmount: () => handle.unmount(),
      };
      return { mounted: true };
    });

    expect(mountResult.mounted).toBe(true);

    // Persistent assist banner must render with brand, model, and self-reported proof.
    await expect(page.getByTestId('assist-banner')).toBeVisible();
    await expect(page.getByTestId('assist-pc-brand-model')).toContainText('iBUYPOWER');
    await expect(page.getByTestId('assist-pc-brand-model')).toContainText('Y70 Touch Infinite');
    await expect(page.getByTestId('assist-pc-proof')).toHaveText('PC proof: manufacturer (self-reported)');
    await expect(page.getByTestId('assist-view-only-badge')).toBeVisible();

    // Wait for /ping to land over the fake transport and confirm zero network escapes or 404s.
    await page.waitForFunction(() => {
      const state = (window as unknown as Record<string, { viewPaths: string[] }>).__assistSmoke;
      return state && state.viewPaths.includes('/ping');
    });

    const telemetry = await page.evaluate(() => {
      const state = (window as unknown as Record<string, {
        escapedFetches: string[];
        escapedSockets: string[];
        viewPaths: string[];
        unmount: () => void;
      }>).__assistSmoke;
      const result = {
        escapedFetches: [...state.escapedFetches],
        escapedSockets: [...state.escapedSockets],
        viewPaths: [...state.viewPaths],
      };
      state.unmount();
      return result;
    });

    expect(telemetry.escapedFetches).toEqual([]);
    expect(telemetry.escapedSockets).toEqual([]);
    expect(telemetry.viewPaths).toContain('/ping');
    // Only same-origin assist-dashboard chunks/assets (if lazy-loaded) may be requested, never external or 404s.
    const externalOrApiEscapes = postMountRequests.filter(
      (u) =>
        !u.startsWith(`${CONSOLE_URL}/assist-dashboard/`) &&
        !u.startsWith(`${CONSOLE_URL}/assets/`) &&
        !u.startsWith(`${CONSOLE_URL}/fonts/`),
    );
    expect(externalOrApiEscapes).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});

test.describe('Remote Assist view-only touch panning (L1)', () => {
  test.use({ hasTouch: true, viewport: { width: 1280, height: 800 } });

  test('allows native touch scrolling on containers while blocking taps on controls', async ({ page }) => {
    await page.goto(`${CONSOLE_URL}/`, { waitUntil: 'domcontentloaded' });

    await page.evaluate(async () => {
      const mRes = await fetch('/assist-dashboard/manifest.json', { cache: 'no-store' });
      const m = (await mRes.json()) as { entry: string };
      const mod = await import(/* @vite-ignore */ m.entry);

      const host = document.createElement('div');
      host.id = 'assist-touch-host';
      host.style.cssText = 'position:fixed;inset:0;z-index:10;';
      document.body.appendChild(host);

      const fakeTransport = {
        sessionId: '44444444-4444-4444-8444-444444444444',
        brandId: 'ibuypower',
        brandName: 'iBUYPOWER',
        webCommit: 'd'.repeat(40),
        bundleIntegrityDigest: 'sha384-touch',
        getGrantState: () => ({
          granted: false,
          grantEpoch: 0,
          changeChallengeId: null,
          grantedAtUnixSeconds: null,
          expiresAtUnixSeconds: null,
          changeCount: 0,
        }),
        subscribeGrantState: () => () => {},
        onRevoke: () => () => {},
        onReconnect: () => () => {},
        requestView: async () => ({ id: 1, status: 200, contentType: 'application/json', body: '{}' }),
        requestChange: async () => { throw new Error('blocked'); },
        subscribeTopic: () => () => {},
        subscribeBroadcast: () => () => {},
        getInitialSpecs: () => null,
        getInitialDevices: () => [],
        getInitialBrand: () => null,
        getInitialConnectionState: () => 'connected',
      };

      const handle = mod.mount(host, fakeTransport);

      // Add a scrollable pane and a non-allowed control button inside the document
      // while the view-only window-capture interaction guard is active.
      const scroller = document.createElement('div');
      scroller.id = 'assist-touch-scroller';
      scroller.style.cssText = 'position:fixed;left:40px;top:120px;width:400px;height:300px;overflow-y:auto;z-index:20000;background:#111;';
      const spacer = document.createElement('div');
      spacer.style.cssText = 'height:1800px;padding:16px;';
      const mutatingBtn = document.createElement('button');
      mutatingBtn.id = 'assist-touch-mutating-btn';
      mutatingBtn.type = 'button';
      mutatingBtn.textContent = 'Mutating action';
      let clicks = 0;
      mutatingBtn.addEventListener('click', () => { clicks += 1; });
      spacer.appendChild(mutatingBtn);
      scroller.appendChild(spacer);
      document.body.appendChild(scroller);

      (window as unknown as Record<string, unknown>).__assistTouch = {
        getClicks: () => clicks,
        unmount: () => {
          scroller.remove();
          handle.unmount();
        },
      };
    });

    const scroller = page.locator('#assist-touch-scroller');
    await expect(scroller).toBeVisible();
    const box = await scroller.boundingBox();
    expect(box).not.toBeNull();

    // Perform a real Chromium touch pan (drag upward) over the non-control area of the scroller.
    const cdp = await page.context().newCDPSession(page);
    const startX = Math.round(box!.x + box!.width / 2);
    const startY = Math.round(box!.y + box!.height - 40);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: startX, y: startY, id: 1 }],
    });
    for (let step = 1; step <= 8; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: startX, y: startY - step * 25, id: 1 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });

    // Wait briefly for compositor scroll offset to commit and assert touch panning scrolled.
    await expect.poll(async () => scroller.evaluate((el) => el.scrollTop), { timeout: 3000 }).toBeGreaterThan(20);

    // Tapping a non-allowed mutating control button must still be blocked.
    await page.locator('#assist-touch-mutating-btn').tap({ force: true });
    const result = await page.evaluate(() => {
      const st = (window as unknown as Record<string, { getClicks: () => number; unmount: () => void }>).__assistTouch;
      const clicks = st.getClicks();
      st.unmount();
      return { clicks };
    });
    expect(result.clicks).toBe(0);
  });
});

test.describe('Remote Assist view-only programmatic support bundle download', () => {
  test('triggers support bundle download while keeping non-allowed and unmarked clicks blocked', async ({ page }) => {
    await page.goto(`${CONSOLE_URL}/`, { waitUntil: 'domcontentloaded' });

    await page.evaluate(async () => {
      const mRes = await fetch('/assist-dashboard/manifest.json', { cache: 'no-store' });
      const m = (await mRes.json()) as { entry: string; css: string };
      await new Promise<void>((resolve, reject) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = m.css;
        link.onload = () => resolve();
        link.onerror = () => reject(new Error('CSS failed'));
        document.head.appendChild(link);
      });
      const mod = await import(/* @vite-ignore */ m.entry);

      const host = document.createElement('div');
      host.id = 'assist-download-host';
      host.style.cssText = 'position:fixed;inset:0;z-index:10;';
      document.body.appendChild(host);

      let exportCalls = 0;
      const fakeTransport = {
        sessionId: '55555555-5555-4555-8555-555555555555',
        brandId: 'ibuypower',
        brandName: 'iBUYPOWER',
        webCommit: 'e'.repeat(40),
        bundleIntegrityDigest: 'sha384-download',
        getGrantState: () => ({
          granted: false,
          grantEpoch: 0,
          changeChallengeId: null,
          grantedAtUnixSeconds: null,
          expiresAtUnixSeconds: null,
          changeCount: 0,
        }),
        subscribeGrantState: () => () => {},
        onRevoke: () => () => {},
        onReconnect: () => () => {},
        requestView: async (req: { method: string; path: string }) => {
          const path = req.path.split('?')[0];
          if (path === '/ping') {
            return {
              id: 1,
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ service: 'nexus', version: 'test', initialized: true, platform: 'windows' }),
            };
          }
          if (path === '/profiles') {
            return {
              id: 2,
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ profiles: [{ id: 'default', name: 'Default', createdAt: '', updatedAt: '' }], activeId: 'default' }),
            };
          }
          if (path === '/preferences') {
            return {
              id: 3,
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ language: 'en', themeMode: 'dark', accentColor: '#22c55e' }),
            };
          }
          if (path === '/diagnostics/health') {
            return {
              id: 4,
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                generatedAt: '2026-12-15T00:00:00Z',
                supported: true,
                overall: 'ok',
                components: [],
              }),
            };
          }
          if (path === '/devices' || path === '/devices/all' || path === '/apps-api/installed') {
            return { id: 5, status: 200, contentType: 'application/json', body: '[]' };
          }
          if (path === '/panel/devices') {
            return { id: 6, status: 200, contentType: 'application/json', body: JSON.stringify({ devices: [] }) };
          }
          return { id: 7, status: 404, contentType: 'application/json', body: '{}' };
        },
        requestChange: async () => { throw new Error('blocked'); },
        downloadExport: async (kind: string, path: string) => {
          exportCalls += 1;
          if (kind !== 'support_bundle' || path !== '/diagnostics/support-bundle/download') {
            throw new Error(`Unexpected export: ${kind} ${path}`);
          }
          // Minimal empty ZIP end-of-central-directory record (22 bytes).
          const zipBytes = new Uint8Array([
            0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
          ]);
          return {
            bytes: zipBytes,
            filename: 'nexus-support-bundle-e2e.zip',
            contentType: 'application/zip',
          };
        },
        subscribeTopic: () => () => {},
        subscribeBroadcast: () => () => {},
        getInitialSpecs: () => null,
        getInitialDevices: () => [],
        getInitialBrand: () => null,
        getInitialConnectionState: () => 'connected',
      };

      const handle = mod.mount(host, fakeTransport);

      // Probe elements outside allowlist to verify user clicks and unmarked programmatic clicks stay blocked.
      const blockedBtn = document.createElement('button');
      blockedBtn.id = 'assist-download-blocked-btn';
      blockedBtn.type = 'button';
      blockedBtn.textContent = 'Blocked control';
      blockedBtn.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:20000;';
      let blockedBtnClicks = 0;
      blockedBtn.addEventListener('click', () => { blockedBtnClicks += 1; });
      document.body.appendChild(blockedBtn);

      (window as unknown as Record<string, unknown>).__assistDownloadTest = {
        getExportCalls: () => exportCalls,
        getBlockedBtnClicks: () => blockedBtnClicks,
        runUnmarkedProgrammaticClicks: () => {
          let unmarkedAnchorFired = false;
          const url = URL.createObjectURL(new Blob(['nope'], { type: 'text/plain' }));
          const unmarked = document.createElement('a');
          unmarked.href = url;
          unmarked.download = 'unmarked.txt';
          unmarked.addEventListener('click', () => { unmarkedAnchorFired = true; });
          document.body.appendChild(unmarked);
          unmarked.click();
          unmarked.remove();
          URL.revokeObjectURL(url);

          blockedBtn.click();
          return { unmarkedAnchorFired, blockedBtnClicks };
        },
        unmount: () => {
          blockedBtn.remove();
          handle.unmount();
        },
      };
    });

    // Navigate to Diagnostics in the assist sidebar (allowed in view-only).
    await page.getByRole('button', { name: 'Diagnostics' }).click();
    const downloadBtn = page.getByRole('button', { name: 'Export support bundle' });
    await expect(downloadBtn).toBeVisible({ timeout: 10_000 });

    // Click the real Support bundle button and assert the browser download event fires.
    const downloadPromise = page.waitForEvent('download', { timeout: 5_000 });
    await downloadBtn.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^nexus-support-.*\.zip$/);

    // A real user click on a non-allowed control must still be blocked.
    await page.locator('#assist-download-blocked-btn').click({ force: true });

    // Programmatic clicks on an unmarked <a download> and a non-allowed <button> must still be blocked.
    const probe = await page.evaluate(() => {
      const st = (window as unknown as Record<string, {
        getExportCalls: () => number;
        getBlockedBtnClicks: () => number;
        runUnmarkedProgrammaticClicks: () => { unmarkedAnchorFired: boolean; blockedBtnClicks: number };
        unmount: () => void;
      }>).__assistDownloadTest;
      const exportCalls = st.getExportCalls();
      const afterUserClick = st.getBlockedBtnClicks();
      const prog = st.runUnmarkedProgrammaticClicks();
      st.unmount();
      return { exportCalls, afterUserClick, ...prog };
    });

    expect(probe.exportCalls).toBe(1);
    expect(probe.afterUserClick).toBe(0);
    expect(probe.unmarkedAnchorFired).toBe(false);
    expect(probe.blockedBtnClicks).toBe(0);
  });
});
