// Filters locale keys that belong only to web-hosted or dev-tools-only surfaces
// out of the shipped service bundle (BUILD_TARGET=service).
// No node imports here so Vitest tests in the app project can import it directly.

export const ASSIST_REP_ONLY_PREFIXES = [
  'assist.rep.',
  'assist.console.',
  'assist.error.',
  'assist.viewer.',
  'assist.pcProof.',
] as const;

export const PUBLIC_WEB_ONLY_PREFIXES = [
  'auth.verify.',
  'auth.recover.',
  'auth.confirmPassword.',
] as const;

export const DEV_TOOLS_ONLY_PREFIXES = [
  'tools.',
  'storybook.',
  'store.effects.',
  'account.effects.',
] as const;

const SERVICE_SITE_KEEP_KEYS = new Set(['site.download.meta']);

// The customer's Remote Assist card shows this one when the service is unreachable.
const SERVICE_ASSIST_KEEP_KEYS = new Set(['assist.error.unavailable']);

const REP_KEY_IN_BUNDLE_RE = /["']assist\.(?:rep|console|error(?!\.unavailable["'])|viewer|pcProof|dashboard)\./;

export interface ServiceLocaleFilterOptions {
  devTools?: boolean;
}

export function isAssistRepOnlyKey(key: string): boolean {
  return ASSIST_REP_ONLY_PREFIXES.some((prefix) => key.startsWith(prefix)) && !SERVICE_ASSIST_KEEP_KEYS.has(key);
}

export function isMarketingSiteOnlyKey(key: string): boolean {
  if (!key.startsWith('site.')) return false;
  if (key.startsWith('site.gate.') || SERVICE_SITE_KEEP_KEYS.has(key)) return false;
  return true;
}

export function isPublicWebOnlyKey(key: string): boolean {
  return PUBLIC_WEB_ONLY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function isDevToolsOnlyKey(key: string): boolean {
  return DEV_TOOLS_ONLY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function shouldExcludeFromServiceLocale(
  key: string,
  options: ServiceLocaleFilterOptions = {},
): boolean {
  if (isAssistRepOnlyKey(key) || isMarketingSiteOnlyKey(key) || isPublicWebOnlyKey(key)) {
    return true;
  }
  if (!options.devTools && isDevToolsOnlyKey(key)) {
    return true;
  }
  return false;
}

export function filterServiceLocale(
  locale: Record<string, string>,
  options: ServiceLocaleFilterOptions = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(locale)) {
    if (!shouldExcludeFromServiceLocale(key, options)) {
      out[key] = value;
    }
  }
  return out;
}

/** Returns the first matching leaked rep-only key prefix in a JS chunk, or null if clean. */
export function findLeakedRepLocaleKey(chunkCode: string): string | null {
  const match = REP_KEY_IN_BUNDLE_RE.exec(chunkCode);
  return match ? match[0].slice(1) : null;
}
