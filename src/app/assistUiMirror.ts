import { authFetchWithStatus } from '../api/service';
import { applyAccentColor, applyBackgroundMode, applyThemeMode, loadSettings } from '../lib/settings';

// Browser-local UI state the rep's dashboard mirrors; sign-in and device identity keys never leave the PC.
const MIRROR_EXCLUDED = /token|refresh|account|link|secret|password|panel_device|simulated/i;

function isMirrored(key: string): boolean {
  return (key === 'nexus_settings' || key.startsWith('nexus.')) && !MIRROR_EXCLUDED.test(key);
}

let lastPublished = '';

/** Customer: publishes the mirrored localStorage keys when they change. */
export async function publishCustomerUiState(): Promise<void> {
  const snapshot: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !isMirrored(key)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) snapshot[key] = value;
  }
  const ui = JSON.stringify(snapshot);
  if (ui === lastPublished || ui.length > 65536) return;
  const { response } = await authFetchWithStatus('/assist/ui-state', { method: 'POST', body: { ui } });
  if (response?.ok) lastPublished = ui;
}

/** Customer: reports the page the customer opened so the rep's dashboard follows. */
export async function reportCustomerViewing(path: string): Promise<void> {
  await authFetchWithStatus('/assist/viewing', { method: 'POST', body: { path } }).catch(() => null);
}

/** Rep: writes the customer's UI state into this dashboard and re-applies the theme. */
export function applyMirroredUiState(ui: string): void {
  let snapshot: Record<string, unknown>;
  try { snapshot = JSON.parse(ui) as Record<string, unknown>; } catch { return; }
  for (const [key, value] of Object.entries(snapshot)) {
    if (!isMirrored(key) || typeof value !== 'string') continue;
    const old = localStorage.getItem(key);
    if (old === value) continue;
    localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue: old, newValue: value, storageArea: localStorage }));
  }
  const { general } = loadSettings();
  applyThemeMode(general.themeMode);
  applyAccentColor(general.accentColor);
  applyBackgroundMode(general.backgroundMode);
}
