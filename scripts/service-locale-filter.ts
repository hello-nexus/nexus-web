// Filters locale keys that belong only to web-hosted surfaces (the Remote Assist
// rep site and console) out of the service bundle (BUILD_TARGET=service).
// No node imports here so Vitest tests in the app project can import it directly.

export const ASSIST_REP_ONLY_PREFIXES = [
  'assist.rep.',
  'assist.console.',
  'assist.error.',
  'assist.viewer.',
  'assist.pcProof.',
] as const;

const REP_KEY_IN_BUNDLE_RE = /["']assist\.(?:rep|console|error|viewer|pcProof|dashboard)\./;

export function isAssistRepOnlyKey(key: string): boolean {
  return ASSIST_REP_ONLY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function shouldExcludeFromServiceLocale(key: string): boolean {
  return isAssistRepOnlyKey(key);
}

export function filterServiceLocale(locale: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(locale)) {
    if (!shouldExcludeFromServiceLocale(key)) {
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
