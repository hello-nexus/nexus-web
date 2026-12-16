// Opens an https URL in the SYSTEM browser, not in the panel's own WebView.
// The service route runs in the user's desktop session, so a kiosk panel
// (Y70, Q-series) or the desktop dashboard both land the page on the PC's
// default browser. window.open is the fallback when the service is not
// reachable (a web-hosted remote panel), never the first choice: a kiosk
// WebView has nowhere to put a new window.
import { isAssistMode } from '../../api/assistTransport';
import { postService } from '../../api/service';

const HTTPS = /^https:\/\/[^\s/]+/i;

export function isExternalHttpsUrl(url: unknown): url is string {
  return typeof url === 'string' && HTTPS.test(url);
}

// The route answers the ApiResponse envelope at HTTP 200 whether or not it
// could open anything (no interactive session, rejected URL), so success is
// the envelope's error flag, not the status. `appId` attributes an SDK app's
// link press in product telemetry.
export async function openExternalUrl(url: string, appId?: string): Promise<void> {
  if (!isExternalHttpsUrl(url)) return;
  if (isAssistMode()) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  let opened = false;
  try {
    const res = await postService<{ error?: boolean }>('/system/open-url', appId ? { url, appId } : { url });
    opened = res !== null && res.error !== true;
  } catch {
    opened = false;
  }
  if (!opened) window.open(url, '_blank', 'noopener');
}
