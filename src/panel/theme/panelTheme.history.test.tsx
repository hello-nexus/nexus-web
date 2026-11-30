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
const tpl = vi.hoisted(() => ({ templates: {} as Record<string, unknown> }));
vi.mock('../../hooks/useAnimateTemplates', () => ({ useAnimateTemplates: () => ({ templates: tpl.templates }) }));
vi.mock('../../api/lighting', async importOriginal => ({ ...(await importOriginal<typeof import('../../api/lighting')>()), saveAnimateTemplates: vi.fn(async () => {}) }));
vi.mock('../engine/panelSync', () => ({ broadcastLayoutChanged: vi.fn(), onLayoutChanged: () => () => {} }));

import { usePanelRecord } from '../engine/usePanelRecord';
import { saveAnimateTemplates } from '../../api/lighting';
import { stateCovers, usePanelTheme, type PanelThemeHistory, type PanelThemeState, type TemplateSlotEdit } from './panelTheme';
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
const keysSeen: string[][] = [];
const templates: TemplateSlotEdit[] = [];
const reads: Array<{ first: boolean; key: string }> = [];
let replaced = 0;
const history: PanelThemeHistory = {
  beforePersist: (t, keys) => { before.push(t); keysSeen.push(keys); },
  beforeTemplate: slot => { templates.push(slot); },
  templateReplaced: () => { replaced++; },
  recordRead: (next, first) => { reads.push({ first, key: JSON.stringify(themePatchFromState(next)) }); },
};

function mount() {
  return renderHook(() => {
    const recordState = usePanelRecord('dev1');
    return { panelTheme: usePanelTheme(recordState, 'dev1', true, true, history), recordState };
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
  beforeEach(() => { before.length = 0; keysSeen.length = 0; templates.length = 0; reads.length = 0; replaced = 0; tpl.templates = {}; });

  const edits: Array<[string, (t: Hook['current']['panelTheme']) => void]> = [
    ['accent', t => t.commitAccent('#aa0000')],
    ['background color', t => t.commitBackground('#223344')],
    ['background mode', t => t.commitBackgroundMode('solid')],
    ['background opacity', t => t.commitBackgroundOpacity(0.9)],
    ['frost', t => t.commitBackgroundFrost(80)],
    ['widget opacity', t => t.commitWidgetOpacity(0.2)],
    ['widget labels', t => t.commitWidgetLabels(true)],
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

    await run(result, t => t.restoreTheme(before[0], keysSeen[0]));
    await waitFor(() => expect(stored(result)).toEqual(original));
    expect(before).toHaveLength(1);
  });

  it('writes only the fields the edit wrote when it restores', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    await run(result, t => t.commitBackgroundFrost(80));
    expect(keysSeen[0]).toEqual(['backgroundFrostLevel']);
    await run(result, t => t.restoreTheme(before[0], keysSeen[0]));
    expect(Object.keys(store.patches.at(-1)!)).toEqual(['backgroundFrostLevel']);
  });

  it('reports no entry for a commit that writes what is already there', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    await run(result, t => t.commitBackgroundFrost(30));
    expect(before).toHaveLength(0);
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

  it('keeps the settled theme right when a gradient preview already showed the committed value', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    const stops = [{ at: 0, color: '#112233' }, { at: 1, color: '#445566' }];
    act(() => result.current.panelTheme.previewGaugeGradient(stops));
    await run(result, t => t.commitGaugeGradient(stops));
    expect(before).toHaveLength(1);
    expect(result.current.panelTheme.getSettledTheme().gaugeGradient).toEqual(stops);
    await run(result, t => t.commitBackgroundFrost(80));
    expect(before[1].gaugeGradient).toEqual(stops);
  });

  it('does not report a restore', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    await run(result, t => t.commitBackgroundFrost(80));
    await run(result, t => t.restoreTheme(before[0], keysSeen[0]));
    expect(before).toHaveLength(1);
  });

  it('reports the record read, the first as such', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    expect(reads[0].first).toBe(true);
    await run(result, t => t.commitBackgroundFrost(80));
    await waitFor(() => expect(reads.length).toBeGreaterThan(1));
    expect(reads.slice(1).every(r => !r.first)).toBe(true);
  });

  it('sends theme writes one at a time, so the record ends on the last value', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    store.latency = [120, 5];
    store.n = 0;
    const sent = store.patches.length;
    act(() => result.current.panelTheme.commitBackgroundFrost(60));
    act(() => result.current.panelTheme.commitBackgroundFrost(70));
    act(() => result.current.panelTheme.commitBackgroundOpacity(0.5));
    await act(async () => { await wait(40); });
    // Still waiting on the first; nothing else has gone out.
    expect(store.patches.length).toBe(sent + 1);
    await waitFor(() => expect(store.patches.length).toBe(sent + 2));
    await waitFor(() => expect(store.inflight).toBe(0));
    expect(store.patches[sent + 1]).toEqual({ backgroundFrostLevel: 70, backgroundOpacity: 0.5 });
    expect(store.record.backgroundFrostLevel).toBe(70);
  });

  it('ignores a record read that lands while its own write is in flight', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
    const seen = reads.length;
    store.latency = [200];
    store.n = 0;
    act(() => result.current.panelTheme.commitBackgroundFrost(80));
    act(() => publish());
    await act(async () => { await wait(60); });
    expect(reads.length).toBe(seen);
    await waitFor(() => expect(store.inflight).toBe(0));
    await waitFor(() => expect(reads.length).toBeGreaterThan(seen));
  });

  describe('a background preset slot', () => {
    const slot = (n: number) => ({ n }) as never;
    const bundles = (...slots: unknown[]) => ({ aurora: { slots } });

    it('records the slot before an edit, and offers what was written to a redo before the presets refresh', async () => {
      tpl.templates = bundles(slot(0), slot(1), slot(2));
      const { result } = mount();
      await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
      act(() => result.current.panelTheme.commitBackgroundEffectState(slot(9)));
      expect(templates).toEqual([{ effect: 'aurora', index: 2, state: slot(2) }]);
      // The global presets still show the old slot: the state written is what an undo's counterpart must read.
      expect(result.current.panelTheme.getTemplateState('aurora', 2)).toEqual(slot(9));
      act(() => result.current.panelTheme.restoreTemplate(templates[0]));
      expect(result.current.panelTheme.getTemplateState('aurora', 2)).toEqual(slot(2));
    });

    it('ends the history when the slot is changed from outside, not for the refresh of our own write', async () => {
      tpl.templates = bundles(slot(0), slot(1), slot(2));
      const { result, rerender } = mount();
      await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
      act(() => result.current.panelTheme.commitBackgroundEffectState(slot(9)));
      tpl.templates = bundles(slot(0), slot(1), slot(9));
      rerender();
      expect(replaced).toBe(0);
      tpl.templates = bundles(slot(0), slot(1), slot(5));
      rerender();
      expect(replaced).toBe(1);
    });

    it('composes two quick restores of different slots, though the presets have not refreshed between them', async () => {
      tpl.templates = bundles(slot(0), slot(1), slot(2));
      const { result } = mount();
      await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
      vi.mocked(saveAnimateTemplates).mockClear();
      act(() => result.current.panelTheme.restoreTemplate({ effect: 'aurora', index: 0, state: slot(10) }));
      act(() => result.current.panelTheme.restoreTemplate({ effect: 'aurora', index: 2, state: slot(12) }));
      await waitFor(() => expect(vi.mocked(saveAnimateTemplates).mock.calls.length).toBeGreaterThanOrEqual(2));
      const last = vi.mocked(saveAnimateTemplates).mock.calls.at(-1)![0] as unknown as { aurora: { slots: unknown[] } };
      expect(last.aurora.slots).toEqual([slot(10), slot(1), slot(12)]);
    });

    it('knows its own write in the read-back with keys reordered and defaults added', async () => {
      const written = { speed: 3, params: { a: 1 } } as never;
      tpl.templates = bundles(slot(0), slot(1), { speed: 0, params: { a: 0 } });
      const { result, rerender } = mount();
      await waitFor(() => expect(result.current.recordState.loaded).toBe(true));
      act(() => result.current.panelTheme.commitBackgroundEffectState(written));
      // mergeTemplates puts the defaults first and the stored fields after, and fills what the write lacked.
      tpl.templates = bundles(slot(0), slot(1), { color: '#fff', params: { b: 2, a: 1 }, speed: 3 });
      rerender();
      expect(replaced).toBe(0);
      tpl.templates = bundles(slot(0), slot(1), { color: '#fff', params: { b: 2, a: 7 }, speed: 3 });
      rerender();
      expect(replaced).toBe(1);
    });
  });
});

describe('stateCovers', () => {
  it('ignores key order and extra fields, and sees a different value', () => {
    expect(stateCovers({ b: 2, a: { y: 1, x: 0 }, c: [1, 2] }, { a: { x: 0 }, c: [1, 2] })).toBe(true);
    expect(stateCovers({ a: 1 }, { a: 2 })).toBe(false);
    expect(stateCovers({ c: [1, 2, 3] }, { c: [1, 2] })).toBe(false);
    expect(stateCovers({}, { a: 1 })).toBe(false);
  });
});
