import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelDevicePatch, PanelDeviceRecord } from '../../api/panel';

// A stateful stand-in for the service: PATCH merges into the stored record (an empty string clears a field), every write publishes the panel/device frame, GET returns the stored record.
const store = vi.hoisted(() => ({ record: {} as Record<string, unknown>, patches: [] as Record<string, unknown>[], topics: new Set<(raw: unknown) => void>(), latency: [5, 25] as number[], n: 0, inflight: 0 }));
const publish = () => store.topics.forEach(cb => cb({ deviceId: 'dev1' }));
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

vi.mock('../../api/panel', async importOriginal => {
  const actual = await importOriginal<typeof import('../../api/panel')>();
  return {
    ...actual,
    fetchPanelDeviceWithStatus: vi.fn(async () => {
      store.inflight++;
      await wait(5);
      store.inflight--;
      return { found: true, record: actual.canonicalPanelRecord({ ...store.record } as PanelDeviceRecord) };
    }),
    patchPanelDevice: vi.fn(async (_id: string, patch: PanelDevicePatch) => {
      store.patches.push({ ...patch });
      store.inflight++;
      await wait(store.latency[store.n++ % store.latency.length]);
      for (const [key, value] of Object.entries(patch)) store.record[key] = value === '' ? null : value;
      publish();
      store.inflight--;
      return { ...store.record } as PanelDeviceRecord;
    }),
  };
});
vi.mock('../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, _enabled: boolean, cb: (raw: unknown) => void) => {
    if (topic === 'panel/device') store.topics.add(cb);
  },
}));
vi.mock('../../api/profiles', () => ({ fetchPreferences: vi.fn(async () => ({ panel: {}, theme: {} })) }));
vi.mock('../../hooks/useAnimateTemplates', () => ({ useAnimateTemplates: () => ({ templates: {} }) }));
vi.mock('../../api/lighting', async importOriginal => ({ ...(await importOriginal<typeof import('../../api/lighting')>()), saveAnimateTemplates: vi.fn(async () => {}) }));
vi.mock('../engine/panelSync', () => ({ broadcastLayoutChanged: vi.fn(), onLayoutChanged: () => () => {} }));

import { usePanelRecord } from '../engine/usePanelRecord';
import { usePanelTheme, type PanelThemeState } from './panelTheme';
import { themePatchFromState } from './themePatch';

const AURORA = { backgroundMode: 'shader', backgroundEffect: 'aurora', backgroundTemplate: 2, backgroundTemplates: { aurora: 2, fire: 1 }, backgroundFrostLevel: 30, backgroundOpacity: 0.4, backdrop: 'theme' };

beforeEach(() => {
  store.record = { id: 'dev1', displayName: 'Y70', capabilities: { surface: 'y70', touch: true }, ...AURORA };
  store.patches = [];
  store.topics.clear();
  store.latency = [5];
  store.n = 0;
  store.inflight = 0;
});


const before: PanelThemeState[] = [];

function mount() {
  return renderHook(() => {
    const recordState = usePanelRecord('dev1');
    return { panelTheme: usePanelTheme(recordState, 'dev1', true, true, t => { before.push(t); }), recordState };
  });
}

type Hook = ReturnType<typeof mount>['result'];
async function run(result: Hook, fn: (t: Hook['current']['panelTheme']) => void) {
  const sent = store.patches.length;
  act(() => fn(result.current.panelTheme));
  await waitFor(() => {
    expect(store.patches.length).toBeGreaterThan(sent);
    expect(store.inflight).toBe(0);
  });
}
const stored = (result: Hook) => themePatchFromState(result.current.panelTheme.theme);

describe('usePanelTheme history hooks', () => {
  beforeEach(() => { before.length = 0; });

  const edits: Array<[string, (t: Hook['current']['panelTheme']) => void]> = [
    ['accent', t => t.commitAccent('#aa0000')],
    ['background color', t => t.commitBackground('#223344')],
    ['background mode', t => t.commitBackgroundMode('solid')],
    ['background opacity', t => t.commitBackgroundOpacity(0.9)],
    ['frost', t => t.commitBackgroundFrost(80)],
    ['widget opacity', t => t.commitWidgetOpacity(0.2)],
    ['widget labels', t => t.commitWidgetLabels(false)],
    ['text color', t => t.commitTextColor('#abcdef')],
    ['skin', t => t.commitSkin('pixel')],
  ];

  it.each(edits)('reports the theme before a %s commit and restores it', async (_name, edit) => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    const original = stored(result);
    await run(result, edit);
    expect(before).toHaveLength(1);
    expect(themePatchFromState(before[0])).toEqual(original);

    await run(result, t => t.restoreTheme(before[0]));
    await waitFor(() => expect(stored(result)).toEqual(original));
    expect(before).toHaveLength(1);
  });

  it('reports the theme from before a live preview, not the previewed value', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    const original = stored(result);
    act(() => result.current.panelTheme.previewBackgroundFrost(10));
    act(() => result.current.panelTheme.previewBackgroundFrost(20));
    expect(stored(result).backgroundFrostLevel).toBe(20);
    await run(result, t => t.commitBackgroundFrost(20));
    expect(themePatchFromState(before[0])).toEqual(original);
  });

  it('does not report a restore', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    await run(result, t => t.commitBackgroundFrost(80));
    await run(result, t => t.restoreTheme(before[0]));
    expect(before).toHaveLength(1);
  });
});
