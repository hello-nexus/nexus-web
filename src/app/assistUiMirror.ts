import { authFetchWithStatus } from '../api/service';
import type { AssistTransportLike, AssistUiFrameLike } from '../api/assistTransport';
import { applyAccentColor, applyBackgroundMode, applyThemeMode, loadSettings } from '../lib/settings';

// Browser-local UI state the rep's dashboard mirrors; sign-in and device identity keys never leave the PC.
const MIRROR_EXCLUDED = /token|refresh|account|link|secret|password|panel_device|simulated/i;

export function isMirrored(key: string): boolean {
  return (key === 'nexus_settings' || key.startsWith('nexus.')) && !MIRROR_EXCLUDED.test(key);
}

export function readMirroredSnapshot(storage: Storage = localStorage): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key || !isMirrored(key)) continue;
    const value = storage.getItem(key);
    if (value !== null) snapshot[key] = value;
  }
  return snapshot;
}

type WriteHook = (key: string, value: string | null) => void;

/** localStorage stand-in for the rep: values live in memory only. */
export function createMemoryStorage(onWrite?: WriteHook): Storage {
  const map = new Map<string, string>();
  const storage = {
    get length() { return map.size; },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(String(k)) ?? null,
    setItem: (k: string, v: string) => { map.set(String(k), String(v)); onWrite?.(String(k), String(v)); },
    removeItem: (k: string) => { if (map.delete(String(k))) onWrite?.(String(k), null); },
    clear: () => { const keys = Array.from(map.keys()); map.clear(); for (const k of keys) onWrite?.(k, null); },
  };
  return storage as Storage;
}

function replaceLocalStorage(next: Storage): () => void {
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', { configurable: true, get: () => next });
  return () => {
    if (original) Object.defineProperty(window, 'localStorage', original);
    else delete (window as { localStorage?: Storage }).localStorage;
  };
}

function reapplyAppearance(): void {
  const { general } = loadSettings();
  applyThemeMode(general.themeMode);
  applyAccentColor(general.accentColor);
  applyBackgroundMode(general.backgroundMode);
}

function setMirrored(key: string, value: string | null): void {
  if (!isMirrored(key)) return;
  const old = localStorage.getItem(key);
  if (old === value) return;
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
  window.dispatchEvent(new StorageEvent('storage', { key, oldValue: old, newValue: value }));
}

/** Writes changes (null removes a key) into this dashboard's storage and re-applies the theme. */
export function applyMirroredChanges(changes: Readonly<Record<string, string | null>>): void {
  for (const [key, value] of Object.entries(changes)) setMirrored(key, value);
  reapplyAppearance();
}

function applySnapshot(snapshot: Readonly<Record<string, string>>): void {
  const changes: Record<string, string | null> = { ...snapshot };
  for (const key of Object.keys(readMirroredSnapshot())) if (!(key in snapshot)) changes[key] = null;
  applyMirroredChanges(changes);
}

/** Rep: swaps localStorage for memory and keeps it in step with the customer's, both ways. */
export function startRepUiMirror(transport: AssistTransportLike): () => void {
  let applying = false;
  const memory = createMemoryStorage((key, value) => {
    if (applying || !isMirrored(key)) return;
    void transport.sendUiFrame({ t: 'ui_state', key, value }).catch(() => {});
  });
  const restore = replaceLocalStorage(memory);
  const off = transport.onUiFrame((frame: AssistUiFrameLike) => {
    if (frame.t !== 'ui_state') return;
    applying = true;
    try {
      if (frame.snapshot) applySnapshot(frame.snapshot);
      else if (frame.key) applyMirroredChanges({ [frame.key]: frame.value ?? null });
    } finally {
      applying = false;
    }
  });
  return () => {
    off();
    restore();
  };
}

let published: Record<string, string> | null = null;

/** Customer: sends a snapshot first, then only the keys that changed. */
export async function publishCustomerUiState(): Promise<void> {
  const snapshot = readMirroredSnapshot();
  let body: Record<string, unknown>;
  if (published === null) {
    body = { snapshot };
  } else {
    const changes: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(snapshot)) if (published[k] !== v) changes[k] = v;
    for (const k of Object.keys(published)) if (!(k in snapshot)) changes[k] = null;
    if (Object.keys(changes).length === 0) return;
    body = { changes };
  }
  const { response } = await authFetchWithStatus('/assist/ui-state', { method: 'POST', body });
  if (response?.ok) published = snapshot;
}

/** Customer: the next publish starts a new session with a snapshot. */
export function resetCustomerUiMirror(): void {
  published = null;
}

/** Customer: applies the rep's changes without echoing them back. */
export function applyRepUiChanges(changes: Readonly<Record<string, string | null>>): void {
  applyMirroredChanges(changes);
  if (!published) return;
  for (const [k, v] of Object.entries(changes)) {
    if (!isMirrored(k)) continue;
    if (v === null) delete published[k];
    else published[k] = v;
  }
}

/** Customer: reports the page the customer opened so the rep's dashboard follows. */
export async function reportCustomerViewing(path: string): Promise<void> {
  await authFetchWithStatus('/assist/viewing', { method: 'POST', body: { path } }).catch(() => null);
}
