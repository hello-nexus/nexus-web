import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLocalAssistDashboardLoader,
  DEFAULT_ASSIST_DASHBOARD_CSS_URL,
  DEFAULT_ASSIST_DASHBOARD_ENTRY_URL,
  DEFAULT_ASSIST_DASHBOARD_MANIFEST_URL,
  type AssistDashboardManifest,
  type AssistDashboardModule,
} from './assistDashboardLoader';

describe('AssistDashboardLoader', () => {
  afterEach(() => {
    document.querySelectorAll('link[data-assist-dashboard-css]').forEach((el) => el.remove());
  });

  it('reads entry and css paths from manifest.json and injects the exact stylesheet', async () => {
    const mountFn = vi.fn(() => ({ unmount: vi.fn() }));
    const manifest: AssistDashboardManifest = {
      entry: '/assist-dashboard/assist-dashboard.js',
      css: '/assist-dashboard/assets/assist-dashboard-hash123.css',
      files: [
        '/assist-dashboard/assist-dashboard.js',
        '/assist-dashboard/assets/assist-dashboard-hash123.css',
        '/assist-dashboard/manifest.json',
      ],
    };
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe(DEFAULT_ASSIST_DASHBOARD_MANIFEST_URL);
      return new Response(JSON.stringify(manifest), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const importer = vi.fn(async (url: string): Promise<AssistDashboardModule> => {
      expect(url).toBe(manifest.entry);
      return { mount: mountFn };
    });

    const loader = createLocalAssistDashboardLoader({ fetchImpl, importer });
    const mod = await loader.load({
      webCommit: 'a'.repeat(40),
      bundleIntegrityDigest: 'sha384-test',
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(importer).toHaveBeenCalledTimes(1);
    expect(mod.mount).toBe(mountFn);

    const link = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][data-assist-dashboard-css]');
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe(manifest.css);
  });

  it('fails closed when the loaded module does not export mount()', async () => {
    const loader = createLocalAssistDashboardLoader({
      importer: async () => ({}),
    });

    await expect(
      loader.load({
        webCommit: 'a'.repeat(40),
        bundleIntegrityDigest: 'sha384-test',
      }),
    ).rejects.toThrow(/mount/i);
  });

  it('built dist/assist-dashboard/manifest.json agrees with the emitted files and default URLs', () => {
    const distDir = resolve(process.cwd(), 'dist');
    const manifestPath = resolve(distDir, 'assist-dashboard', 'manifest.json');
    if (!existsSync(manifestPath)) {
      // Skip only in clean checkouts before `npm run build` has run.
      return;
    }
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as Partial<AssistDashboardManifest>;
    expect(raw.entry).toBe(DEFAULT_ASSIST_DASHBOARD_ENTRY_URL);
    expect(raw.css).toBe(DEFAULT_ASSIST_DASHBOARD_CSS_URL);
    expect(Array.isArray(raw.files)).toBe(true);
    expect(raw.files).toContain(raw.entry);
    expect(raw.files).toContain(raw.css);
    expect(raw.files).toContain(DEFAULT_ASSIST_DASHBOARD_MANIFEST_URL);

    // Every entry/css file referenced by the manifest must exist on disk.
    expect(existsSync(resolve(distDir, raw.entry!.slice(1)))).toBe(true);
    expect(existsSync(resolve(distDir, raw.css!.slice(1)))).toBe(true);
  });
});
