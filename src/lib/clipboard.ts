import { setPcClipboardText } from '../api/clipboardHistory';
import { isLocalhostUnreachable } from '../api/service';

/** Copies `text`; false when the browser refused. navigator.clipboard exists only on secure origins, so a LAN http dashboard falls back to a selected textarea. */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Denied: try the selection route below.
    }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

/**
 * Where a widget copy goes. 'pc': the service only, for a streamed screen whose headless renderer's own clipboard is
 * not the user's. 'pcFirst': a kiosk window this PC shows, which may not have focus. 'browser': dashboard and phones.
 */
export type WidgetCopyRoute = 'pc' | 'pcFirst' | 'browser';

export async function copyWidgetText(text: string, route: WidgetCopyRoute): Promise<boolean> {
  const viaPc = () => (isLocalhostUnreachable() ? Promise.resolve(false) : setPcClipboardText(text));
  if (route === 'pc') return viaPc();
  if (route === 'pcFirst') return (await viaPc()) || (document.hasFocus() && copyText(text));
  return (await copyText(text)) || viaPc();
}
