import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RECENT_WIDGETS_CAP, UiSettingsProvider, useRecentWidgets } from './useUiSettings';

const h = vi.hoisted(() => ({ fetchPreferences: vi.fn(), savePreferences: vi.fn(), setLanguage: vi.fn() }));

vi.mock('./useMultiplexSocket', () => ({ useTopicCallback: () => {} }));
vi.mock('../api/profiles', async (orig) => ({
  ...(await orig<typeof import('../api/profiles')>()),
  fetchPreferences: h.fetchPreferences,
  savePreferences: h.savePreferences,
}));
// A stable identity: a fresh function each render would change the provider's reload deps and loop.
vi.mock('../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k, setLanguage: h.setLanguage }) }));

const seen: { api: ReturnType<typeof useRecentWidgets> | null } = { api: null };
function Probe() {
  seen.api = useRecentWidgets();
  return null;
}

const serverPrefs = (recentWidgets?: string[]) => ({
  theme: { themeMode: 'dark', accentColor: '#2563eb', language: 'en' },
  ui: recentWidgets ? { recentWidgets } : {},
});
const mount = async () => {
  await act(async () => { render(<UiSettingsProvider serviceOnline manageDom><Probe /></UiSettingsProvider>); });
  await act(async () => { await Promise.resolve(); });
};
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 300)); });

afterEach(() => {
  vi.clearAllMocks();
  seen.api = null;
  localStorage.clear();
});

describe('useRecentWidgets', () => {
  it('caps at four', () => {
    expect(RECENT_WIDGETS_CAP).toBe(4);
  });

  it('reads the list the service holds, so it is shared by every picker and survives a restart', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs(['clock', 'media']));
    await mount();
    expect(seen.api!.recents).toEqual(['clock', 'media']);
  });

  it('puts the newest first, drops a repeat, keeps four and saves the list to the service', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs(['a', 'b', 'c', 'd']));
    h.savePreferences.mockResolvedValue(undefined);
    await mount();

    await act(async () => { seen.api!.record('c'); });
    expect(seen.api!.recents).toEqual(['c', 'a', 'b', 'd']);
    await act(async () => { seen.api!.record('e'); });
    expect(seen.api!.recents).toEqual(['e', 'c', 'a', 'b']);
    await settle();
    expect(h.savePreferences).toHaveBeenLastCalledWith({ ui: { recentWidgets: ['e', 'c', 'a', 'b'] } });
  });

  it('records two adds in a row without losing the first', async () => {
    h.fetchPreferences.mockResolvedValue(serverPrefs());
    h.savePreferences.mockResolvedValue(undefined);
    await mount();
    await act(async () => { seen.api!.record('x'); seen.api!.record('y'); });
    expect(seen.api!.recents).toEqual(['y', 'x']);
  });

  it('is empty and does nothing outside a provider', () => {
    render(<Probe />);
    expect(seen.api!.recents).toEqual([]);
    expect(() => seen.api!.record('x')).not.toThrow();
  });
});
