import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandContext, SearchEntry } from './types';
import { EMPTY_LIVE_STATE } from './useSearchLiveState';

// A cold module graph per flavor is slow under load.
vi.setConfig({ testTimeout: 30_000 });

// The Wingman switch is read when providers loads, so each flavor gets a fresh module graph.
const build = vi.hoisted(() => ({ wingman: false }));
vi.mock('../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.wingman; } }));

function ctx(): CommandContext {
  return {
    t: (k: string) => k,
    online: true,
    devices: [],
    settings: {
      themeMode: 'dark', accentColor: '#2563eb', language: 'en', backgroundMode: 'flat',
      showWindowsTrayIcon: true, showMacStatusBarIcon: false, showConflictAlerts: false,
      updateMode: 'always', updateChannel: 'production',
    } as CommandContext['settings'],
    updateSettings: () => {},
    panel: { remoteEnabled: true, relayEnabled: false, wifiEnabled: false },
    platform: 'windows',
    live: EMPTY_LIVE_STATE,
    profiles: [{ id: 'default', name: 'Default' }],
    activeProfileId: 'default',
    switchProfile: () => {},
    host: { goView: () => {}, goSection: () => {} },
    notify: () => {},
    close: () => {},
  };
}

async function entriesFor(wingman: boolean): Promise<SearchEntry[]> {
  build.wingman = wingman;
  vi.resetModules();
  const { buildEntries } = await import('./providers');
  return buildEntries(ctx());
}

const AI_ITEM_IDS = [
  'setting:settings.ai.token.label',
  'setting:settings.ai.rotate.label',
  ...['telemetry', 'cooling', 'lighting', 'profiles', 'history'].map(k => `setting:settings.ai.capability.${k}.label`),
];

beforeEach(() => { build.wingman = false; });

describe('search entries in the public flavor', () => {
  it('has no Wingman entry and no entry that points at a Wingman tab', async () => {
    const entries = await entriesFor(false);
    const ids = entries.map(e => e.id);
    expect(ids).not.toContain('settings:wingman');
    expect(ids).not.toContain('app:wingman');
    expect(ids).not.toContain('setting:settings.wingmanAi.assistant.runtime.label');
    expect(ids).not.toContain('setting:settings.ai.assistant.model.label');
    for (const e of entries) {
      expect(`${e.title} ${e.subtitle ?? ''}`).not.toContain('wingman');
    }
  });

  it('keeps the AI Integration items under Privacy with the original labels', async () => {
    const byId = new Map((await entriesFor(false)).map(e => [e.id, e]));
    const master = byId.get('setting:settings.ai.master.label');
    expect(master?.title).toBe('settings.ai.master.label');
    expect(master?.subtitle).toBe('settings.title › settings.tab.privacyData');
    for (const id of AI_ITEM_IDS) {
      const entry = byId.get(id);
      expect(entry, id).toBeDefined();
      expect(entry?.title.startsWith('settings.ai.title › ')).toBe(true);
      expect(entry?.subtitle).toBe('settings.title › settings.tab.privacyData');
    }
  });
});

describe('search entries in a Wingman build', () => {
  it('offers the Wingman tab and page, and points the AI items at the Wingman tab', async () => {
    const byId = new Map((await entriesFor(true)).map(e => [e.id, e]));
    expect(byId.has('settings:wingman')).toBe(true);
    expect(byId.has('app:wingman')).toBe(true);
    const master = byId.get('setting:settings.wingmanAi.master.label');
    expect(master?.subtitle).toBe('settings.title › wingman.title');
    expect(byId.get('setting:settings.ai.token.label')?.title).toBe('settings.ai.mcp.title › settings.ai.token.label');
    expect(byId.has('setting:settings.wingmanAi.assistant.runtime.label')).toBe(true);
  });

  it('offers the Wingman page as "Chat with Wingman", found by the old and new words, and opens the chat', async () => {
    const goView = vi.fn();
    build.wingman = true;
    vi.resetModules();
    const { buildEntries } = await import('./providers');
    const entry = buildEntries({ ...ctx(), host: { goView, goSection: () => {} } }).find(e => e.id === 'app:wingman');
    expect(entry?.title).toBe('wingman.openPage');
    expect(entry?.keywords).toEqual(expect.arrayContaining(['wingman', 'open', 'chat']));
    if (entry?.kind === 'navigate') entry.run();
    expect(goView).toHaveBeenCalledWith('wingman', 'chat');
  });
});
