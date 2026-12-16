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
