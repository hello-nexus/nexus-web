// Typed loader interface for mounting the separate assist-mode dashboard bundle
// inside the Remote Assist console.
//
// Publishing versioned bundles with SRI verification against K_dir's
// console_bundles manifest is a later track; for now, createLocalAssistDashboardLoader()
// loads the locally built assist-dashboard entry behind this typed interface
// without statically bundling the dashboard into the console bootstrap.

import type { AssistDashboardTransport } from './supportStreamClient';

export interface AssistDashboardContext {
  readonly sessionId: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly reportedManufacturer: string;
  readonly reportedModel: string;
  readonly proofLevel: number;
  readonly webCommit: string;
  readonly serviceVersion: string;
  readonly onEndSession?: () => Promise<void> | void;
}

export interface AssistDashboardMountHandle {
  unmount(): void;
}

export type AssistDashboardMountFn = (
  container: HTMLElement,
  transport: AssistDashboardTransport,
  context: AssistDashboardContext,
) => AssistDashboardMountHandle;

export interface AssistDashboardModule {
  mount: AssistDashboardMountFn;
}

export interface AssistDashboardLoadRequest {
  readonly webCommit: string;
  readonly bundleIntegrityDigest: string;
}

export interface AssistDashboardLoader {
  load(request: AssistDashboardLoadRequest): Promise<AssistDashboardModule>;
}

export interface LocalAssistDashboardLoaderOptions {
  readonly entryUrl?: string;
  readonly cssUrl?: string;
  readonly manifestUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly importer?: (url: string) => Promise<unknown>;
}

export interface AssistDashboardManifest {
  readonly entry: string;
  readonly css: string;
  readonly files: readonly string[];
}

export const DEFAULT_ASSIST_DASHBOARD_MANIFEST_URL = '/assist-dashboard/manifest.json';
export const DEFAULT_ASSIST_DASHBOARD_ENTRY_URL = '/assist-dashboard/assist-dashboard.js';
export const DEFAULT_ASSIST_DASHBOARD_CSS_URL = '/assist-dashboard/assist-dashboard.css';

function isSafeAssistDashboardPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('/assist-dashboard/') &&
    !value.includes('..') &&
    !value.includes('\\')
  );
}

async function resolveAssetUrlsFromManifest(
  manifestUrl: string,
  fetchImpl: typeof fetch,
  fallbackEntry: string,
  fallbackCss: string,
): Promise<{ entryUrl: string; cssUrl: string }> {
  const res = await fetchImpl(manifestUrl, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to load assist dashboard manifest (${res.status})`);
  }
  const raw = (await res.json()) as Partial<AssistDashboardManifest>;
  const entryUrl = isSafeAssistDashboardPath(raw.entry) ? raw.entry : fallbackEntry;
  const cssUrl = isSafeAssistDashboardPath(raw.css) ? raw.css : fallbackCss;
  return { entryUrl, cssUrl };
}

function ensureStylesheet(href: string): void {
  if (typeof document === 'undefined' || !href) return;
  const existing = document.querySelector(`link[rel="stylesheet"][data-assist-dashboard-css="${href}"]`);
  if (existing) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-assist-dashboard-css', href);
  document.head.appendChild(link);
}

function assertValidModule(raw: unknown): AssistDashboardModule {
  if (!raw || typeof raw !== 'object' || typeof (raw as { mount?: unknown }).mount !== 'function') {
    throw new Error('Assist dashboard bundle does not export a mount(container, transport, context) function');
  }
  return raw as AssistDashboardModule;
}

export function createLocalAssistDashboardLoader(
  options: LocalAssistDashboardLoaderOptions = {},
): AssistDashboardLoader {
  const explicitEntryUrl = options.entryUrl;
  const explicitCssUrl = options.cssUrl;
  const manifestUrl = options.manifestUrl ?? DEFAULT_ASSIST_DASHBOARD_MANIFEST_URL;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  return {
    async load(): Promise<AssistDashboardModule> {
      if (options.importer) {
        let entryUrl = explicitEntryUrl ?? DEFAULT_ASSIST_DASHBOARD_ENTRY_URL;
        let cssUrl = explicitCssUrl ?? DEFAULT_ASSIST_DASHBOARD_CSS_URL;
        if (!explicitEntryUrl && !explicitCssUrl && options.fetchImpl) {
          const resolved = await resolveAssetUrlsFromManifest(
            manifestUrl,
            options.fetchImpl,
            entryUrl,
            cssUrl,
          );
          entryUrl = resolved.entryUrl;
          cssUrl = resolved.cssUrl;
        }
        ensureStylesheet(cssUrl);
        const loaded = await options.importer(entryUrl);
        return assertValidModule(loaded);
      }
      if (import.meta.env.DEV) {
        // In Vite dev server, load the TypeScript entry directly. Rollup
        // dead-code-eliminates this branch in production builds so the console
        // bootstrap never statically bundles the dashboard.
        const mod = await import('../dashboard/entry');
        return assertValidModule(mod);
      }
      const { entryUrl, cssUrl } =
        explicitEntryUrl && explicitCssUrl
          ? { entryUrl: explicitEntryUrl, cssUrl: explicitCssUrl }
          : await resolveAssetUrlsFromManifest(
              manifestUrl,
              fetchImpl,
              explicitEntryUrl ?? DEFAULT_ASSIST_DASHBOARD_ENTRY_URL,
              explicitCssUrl ?? DEFAULT_ASSIST_DASHBOARD_CSS_URL,
            );
      ensureStylesheet(cssUrl);
      const mod: unknown = await import(/* @vite-ignore */ entryUrl);
      return assertValidModule(mod);
    },
  };
}
