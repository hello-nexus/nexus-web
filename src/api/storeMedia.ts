import { isAssistMode } from './assistTransport';
import { getTokenSync } from './auth';
import { resolveHttp } from './service';

/**
 * Resolves a service-proxied app/store media URL (`/apps-api/...`) onto the
 * service origin and appends `?token=` so `<img>` elements authenticate after
 * the static-suffix auth bypass was removed (M8). External URLs pass through
 * untouched outside assist mode; in assist mode every store media URL is
 * suppressed so no external or un-tunneled image request can escape.
 */
export function storeMediaUrl(url: string): string {
  if (isAssistMode()) return '';
  if (!url.startsWith('/apps-api/')) return url;
  const abs = resolveHttp(url);
  if (!abs) return '';
  const tok = getTokenSync();
  return tok ? `${abs}${abs.includes('?') ? '&' : '?'}token=${encodeURIComponent(tok)}` : abs;
}
