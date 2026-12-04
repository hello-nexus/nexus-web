import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetched = vi.hoisted(() => [] as string[]);
vi.mock('../api/service', () => ({
  fetchService: async (path: string) => { fetched.push(path); return { values: {} }; },
  loopbackFetchInit: {},
  resolveHttp: (p: string) => p,
}));
vi.mock('../api/auth', () => ({ getToken: async () => null, handleUnauthorized: async () => null }));

import { WidgetSettingsBridge, settingDefaults } from './settingsBridge';

beforeEach(() => { fetched.length = 0; WidgetSettingsBridge._resetSharedForTests(); });

describe('settingDefaults', () => {
  it('reports every declared key, null when it has no default, as the service does', () => {
    expect(settingDefaults([{ key: 'zone', default: 'UTC' }, { key: 'label' }])).toEqual({ zone: 'UTC', label: null });
    expect(settingDefaults(undefined)).toEqual({});
  });
});

describe('WidgetSettingsBridge app id', () => {
  it('names the app on the settings read, and adopts it when a later caller supplies it', async () => {
    WidgetSettingsBridge.for('inst');
    const bridge = WidgetSettingsBridge.for('inst', 'com.example.app');
    await bridge.load();
    expect(fetched).toEqual(['/apps-api/instance/inst/settings?appId=com.example.app']);
  });
});
