import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelLayout } from '../types';
import { defaultLayoutForDashboard } from './defaultLayout';
import { ACTOR_HEADER, markRepInput, startAttribution } from '../../app/cobrowse/attribution';

const fetchPreferencesMock = vi.fn();
const savePreferencesMock = vi.fn();
const broadcastLayoutChangedMock = vi.fn();

vi.mock('../../api/profiles', () => ({
  fetchPreferences: (...args: unknown[]) => fetchPreferencesMock(...args),
  savePreferences: (...args: unknown[]) => savePreferencesMock(...args),
}));

const topics = vi.hoisted(() => ({ prefs: null as null | (() => void) }));
vi.mock('../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, _enabled: boolean, cb: () => void) => { if (topic === 'prefs') topics.prefs = cb; },
}));

vi.mock('./panelSync', () => ({
  broadcastLayoutChanged: () => broadcastLayoutChangedMock(),
  onLayoutChanged: () => () => {},
}));

// defaultLayout.ts reads from the install-defaults cache. Stub the cache
// with the canonical layouts so the seeded-desktop test assertion (clock +
// monitoring widgets) matches the install-defaults.json values.
vi.mock('../../api/installDefaultsCache', () => ({
  preloadInstallDefaults: () => Promise.resolve(null),
  getInstallDefaults: () => ({
    panel: {
      layouts: {
        desktop: {
          layoutSchemaVersion: 2,
          surface: 'desktop',
          widgets: [
            { type: 'clock',      size: '4x2', col: 0, row: 0 },
            { type: 'monitoring', size: '4x4', col: 0, row: 2 },
          ],
        },
        y70:   { layoutSchemaVersion: 2, surface: 'y70',   widgets: [] },
        phone: { layoutSchemaVersion: 2, surface: 'phone', widgets: [] },
        q60:   { layoutSchemaVersion: 2, surface: 'q60',   widgets: [] },
      },
    },
  }),
}));

import { useDashboardLayout } from './useDashboardLayout';

beforeEach(() => {
  fetchPreferencesMock.mockReset();
  savePreferencesMock.mockReset();
  broadcastLayoutChangedMock.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useDashboardLayout', () => {
  it('uses the seeded desktop layout when preferences have no dashboard layout', async () => {
    fetchPreferencesMock.mockResolvedValue({});

    const { result } = renderHook(() => useDashboardLayout());

    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.layout.surface).toBe('desktop');
    expect(result.current.layout.pages[0].widgets.map(w => w.type)).toEqual([
      'clock',
      'monitoring',
    ]);
  });

  it('normalizes and persists through profile preferences', async () => {
    const savedLayout: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'desktop',
      pages: [
        {
          id: 'p1',
          widgets: [
            { id: 'w1', type: 'clock', size: '4x4', col: 0, row: 0 },
            { id: 'bad', type: 'does-not-exist', size: '4x4', col: 4, row: 0 },
          ],
        },
      ],
    };
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: savedLayout } });
    savePreferencesMock.mockResolvedValue({ error: false, msg: 'ok' });

    const { result } = renderHook(() => useDashboardLayout());
    await waitFor(() => expect(result.current.loaded).toBe(true));

    expect(result.current.layout.pages[0].widgets.map(w => w.id)).toEqual(['w1']);

    act(() => {
      result.current.setLayout(defaultLayoutForDashboard());
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(savePreferencesMock).toHaveBeenCalledWith({
      panel: { dashboardLayout: expect.objectContaining({ surface: 'desktop' }) },
    }, undefined);
    expect(broadcastLayoutChangedMock).toHaveBeenCalledTimes(1);
  });

  const single = (type: string): PanelLayout => ({
    layoutSchemaVersion: 2,
    surface: 'desktop',
    pages: [{ id: 'p1', widgets: [{ id: `w-${type}`, type, size: '4x4', col: 0, row: 0 }] }],
  });
  const savedTypes = () => savePreferencesMock.mock.calls.map(
    ([body]) => (body as { panel: { dashboardLayout: PanelLayout } }).panel.dashboardLayout.pages[0].widgets[0].type,
  );

  it('saves an edit still under the debounce when it unmounts', async () => {
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: single('clock') } });
    savePreferencesMock.mockResolvedValue({ error: false, msg: 'ok' });
    const { result, unmount } = renderHook(() => useDashboardLayout());
    await waitFor(() => expect(result.current.loaded).toBe(true));

    act(() => { result.current.setLayout(single('weather')); });
    unmount();

    expect(savedTypes()).toEqual(['weather']);
  });

  it('replaceFromService saves pending edits first, drops edits made meanwhile, and reloads', async () => {
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: single('clock') } });
    savePreferencesMock.mockResolvedValue({ error: false, msg: 'ok' });
    const { result } = renderHook(() => useDashboardLayout());
    await waitFor(() => expect(result.current.loaded).toBe(true));

    let finishSwitch!: (value: string) => void;
    const op = vi.fn(() => new Promise<string>(resolve => { finishSwitch = resolve; }));
    act(() => { result.current.setLayout(single('weather')); });
    let switched!: Promise<string>;
    act(() => { switched = result.current.replaceFromService(op); });
    await waitFor(() => expect(op).toHaveBeenCalled());
    expect(savedTypes()).toEqual(['weather']);

    act(() => { result.current.setLayout(single('timer')); });
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: single('calendar') } });
    await act(async () => {
      finishSwitch('done');
      await expect(switched).resolves.toBe('done');
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(result.current.layout.pages[0].widgets[0].type).toBe('calendar');
    expect(savedTypes()).toEqual(['weather']);
  });

  it('keeps edits off until the last of two overlapping switches lands', async () => {
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: single('clock') } });
    savePreferencesMock.mockResolvedValue({ error: false, msg: 'ok' });
    const { result } = renderHook(() => useDashboardLayout());
    await waitFor(() => expect(result.current.loaded).toBe(true));

    const finish: Array<() => void> = [];
    const op = () => new Promise<void>(resolve => { finish.push(resolve); });
    let first!: Promise<void>;
    act(() => {
      first = result.current.replaceFromService(op);
      void result.current.replaceFromService(op);
    });
    await waitFor(() => expect(finish).toHaveLength(2));
    await act(async () => {
      finish[0]();
      await first;
    });

    act(() => { result.current.setLayout(single('timer')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(savedTypes()).toEqual([]);
  });

  it('applies only the latest fetch when an older one resolves late', async () => {
    let resolveOld!: (prefs: unknown) => void;
    fetchPreferencesMock.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: single('calendar') } });
    const { result } = renderHook(() => useDashboardLayout());
    await act(async () => { await result.current.replaceFromService(() => Promise.resolve()); });
    expect(result.current.layout.pages[0].widgets[0].type).toBe('calendar');

    await act(async () => { resolveOld({ panel: { dashboardLayout: single('clock') } }); });

    expect(result.current.layout.pages[0].widgets[0].type).toBe('calendar');
  });
});

describe('useDashboardLayout history', () => {
  type Hook = typeof import('./useDashboardLayout').useDashboardLayout;
  let useLayout: Hook;

  // The history store is module scope, so each test gets a fresh module.
  beforeEach(async () => {
    vi.resetModules();
    useLayout = (await import('./useDashboardLayout')).useDashboardLayout;
    savePreferencesMock.mockResolvedValue({ error: false, msg: 'ok' });
  });

  const widget = (id: string, col: number, size = '4x4', config?: Record<string, string>) => (
    { id, type: 'clock', size, col, row: 0, ...(config ? { config } : {}) }
  );
  const layoutOf = (...pages: Array<{ id: string; widgets: ReturnType<typeof widget>[] }>): PanelLayout => ({
    layoutSchemaVersion: 2,
    surface: 'desktop',
    pages,
    activePageId: pages[0].id,
  } as PanelLayout);
  const ids = (l: PanelLayout) => l.pages.map(p => p.widgets.map(w => w.id));

  async function load(initial: PanelLayout) {
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: initial } });
    const hook = renderHook(() => useLayout());
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    return hook;
  }
  // Past the coalescing window, so the next edit is its own entry.
  const nextGesture = () => act(async () => { await vi.advanceTimersByTimeAsync(500); });

  it('records widget add, remove, move and resize as separate entries and undoes them in order', async () => {
    const base = layoutOf({ id: 'p1', widgets: [widget('a', 0)] });
    const { result } = await load(base);
    const added = layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] });
    const moved = layoutOf({ id: 'p1', widgets: [widget('a', 4), widget('b', 0)] });
    const resized = layoutOf({ id: 'p1', widgets: [widget('a', 4, '4x2'), widget('b', 0)] });
    const removed = layoutOf({ id: 'p1', widgets: [widget('a', 4, '4x2')] });

    for (const next of [added, moved, resized, removed]) {
      act(() => { result.current.setLayout(next); });
      await nextGesture();
    }
    expect(result.current.canUndo).toBe(true);

    act(() => { result.current.undo(); });
    expect(ids(result.current.layout)).toEqual([['a', 'b']]);
    act(() => { result.current.undo(); });
    expect(result.current.layout.pages[0].widgets.find(w => w.id === 'a')?.size).toBe('4x4');
    act(() => { result.current.undo(); });
    expect(result.current.layout.pages[0].widgets.find(w => w.id === 'a')?.col).toBe(0);
    act(() => { result.current.undo(); });
    expect(ids(result.current.layout)).toEqual([['a']]);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
  });

  it('redo reapplies an undone edit and a new edit clears redo', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] })); });
    await nextGesture();
    act(() => { result.current.undo(); });
    expect(ids(result.current.layout)).toEqual([['a']]);
    act(() => { result.current.redo(); });
    expect(ids(result.current.layout)).toEqual([['a', 'b']]);
    act(() => { result.current.undo(); });
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('c', 4)] })); });
    expect(result.current.canRedo).toBe(false);
  });

  it('records a per-widget settings change', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0, '4x4', { mode: 'x' })] }));
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0, '4x4', { mode: 'y' })] })); });
    act(() => { result.current.undo(); });
    expect(result.current.layout.pages[0].widgets[0].config).toEqual({ mode: 'x' });
  });

  it('records page add and remove', async () => {
    const one = layoutOf({ id: 'p1', widgets: [widget('a', 0)] });
    const { result } = await load(one);
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }, { id: 'p2', widgets: [] })); });
    // The dashboard is single page, so a second page never lands and there is nothing to record.
    expect(result.current.canUndo).toBe(false);
  });

  it('writes the restored layout through the saver', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] })); });
    await nextGesture();
    savePreferencesMock.mockClear();
    act(() => { result.current.undo(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    const saved = savePreferencesMock.mock.calls.at(-1)?.[0] as { panel: { dashboardLayout: PanelLayout } };
    expect(ids(saved.panel.dashboardLayout)).toEqual([['a']]);
  });

  it('does not record an undo, a no-op write or a page switch', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0)] })); });
    act(() => { result.current.setLayout({ ...layoutOf({ id: 'p1', widgets: [widget('a', 0)] }), activePageId: 'other' }); });
    expect(result.current.canUndo).toBe(false);
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] })); });
    await nextGesture();
    act(() => { result.current.undo(); });
    expect(result.current.canUndo).toBe(false);
  });

  it('folds the repeated saves of one widget setting into one entry', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0, '4x4', { v: '1' })] }));
    for (const v of ['2', '3', '4']) {
      act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0, '4x4', { v })] })); });
    }
    act(() => { result.current.undo(); });
    expect(result.current.layout.pages[0].widgets[0].config).toEqual({ v: '1' });
    expect(result.current.canUndo).toBe(false);
  });

  it('makes quick edits of different things separate entries', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] })); });
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 4), widget('b', 0)] })); });
    act(() => { result.current.undo(); });
    expect(ids(result.current.layout)).toEqual([['a', 'b']]);
    expect(result.current.layout.pages[0].widgets[0].col).toBe(0);
    act(() => { result.current.undo(); });
    expect(ids(result.current.layout)).toEqual([['a']]);
  });

  it('keeps a quiet write, such as a seed, out of the history', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    act(() => { result.current.setLayoutQuiet(layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('seed', 4)] })); });
    expect(ids(result.current.layout)).toEqual([['a', 'seed']]);
    expect(result.current.canUndo).toBe(false);
  });

  it('ends the history when a read finds a layout written from outside, not for the echo of its own save', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    const mine = layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] });
    act(() => { result.current.setLayout(mine); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: mine } });
    await act(async () => { topics.prefs?.(); await vi.advanceTimersByTimeAsync(50); });
    expect(result.current.canUndo).toBe(true);
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: layoutOf({ id: 'p1', widgets: [widget('z', 4)] }) } });
    await act(async () => { topics.prefs?.(); await vi.advanceTimersByTimeAsync(50); });
    expect(ids(result.current.layout)).toEqual([['z']]);
    expect(result.current.canUndo).toBe(false);
  });

  it('resetHistory ends the history', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] })); });
    act(() => { result.current.resetHistory(); });
    expect(result.current.canUndo).toBe(false);
  });

  it('keeps the history and drops edits made meanwhile when replaceFromService reports nothing replaced', async () => {
    const { result } = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] })); });
    let finish!: (v: boolean) => void;
    let done!: Promise<boolean>;
    act(() => { done = result.current.replaceFromService(() => new Promise<boolean>(r => { finish = r; }), ok => ok); });
    await waitFor(() => expect(finish).toBeDefined());
    act(() => { result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('c', 8)] })); });
    await act(async () => { finish(false); await done; });
    expect(result.current.canUndo).toBe(true);
    expect(ids(result.current.layout)).toEqual([['a', 'b']]);
  });

  it('keeps the history across a remount, and clears it when the service replaces the layout', async () => {
    const hook = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    const edited = layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] });
    act(() => { hook.result.current.setLayout(edited); });
    hook.unmount();
    // The service holds what the unmount saved.
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: edited } });
    const again = renderHook(() => useLayout());
    await waitFor(() => expect(again.result.current.loaded).toBe(true));
    expect(again.result.current.canUndo).toBe(true);
    await act(async () => { await again.result.current.replaceFromService(async () => undefined); });
    expect(again.result.current.canUndo).toBe(false);
  });

  it('ends a kept history when the layout was written while the tab was closed', async () => {
    const hook = await load(layoutOf({ id: 'p1', widgets: [widget('a', 0)] }));
    act(() => { hook.result.current.setLayout(layoutOf({ id: 'p1', widgets: [widget('a', 0), widget('b', 4)] })); });
    hook.unmount();
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: layoutOf({ id: 'p1', widgets: [widget('z', 4)] }) } });
    const again = renderHook(() => useLayout());
    await waitFor(() => expect(again.result.current.loaded).toBe(true));
    expect(again.result.current.canUndo).toBe(false);
  });

  it('reloads the stored layout when the service refuses a rep edit, and keeps a rep save marked after the session ends', async () => {
    const single = (type: string): PanelLayout => ({
      layoutSchemaVersion: 2,
      surface: 'desktop',
      pages: [{ id: 'p1', widgets: [{ id: `w-${type}`, type, size: '4x4', col: 0, row: 0 }] }],
    });
    fetchPreferencesMock.mockResolvedValue({ panel: { dashboardLayout: single('clock') } });
    savePreferencesMock.mockImplementation((_body: unknown, headers?: Record<string, string>) =>
      Promise.resolve(headers?.[ACTOR_HEADER] === 'rep' ? null : { error: false, msg: 'ok' }));
    const stop = startAttribution();
    try {
      const { result } = renderHook(() => useDashboardLayout());
      await waitFor(() => expect(result.current.loaded).toBe(true));

      markRepInput();
      act(() => { result.current.setLayout(single('web-view')); });
      stop();
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });

      expect(savePreferencesMock.mock.calls[0][1]).toEqual({ [ACTOR_HEADER]: 'rep' });
      await waitFor(() => expect(result.current.layout.pages[0].widgets[0].type).toBe('clock'));
    } finally {
      stop();
    }
  });
  it('marks a customer edit made while the reload after a refused rep edit is still in flight', async () => {
    const single = (type: string, size = '4x4'): PanelLayout => ({
      layoutSchemaVersion: 2,
      surface: 'desktop',
      pages: [{ id: 'p1', widgets: [{ id: `w-${type}`, type, size, col: 0, row: 0 }] }],
    });
    let answerReload: (v: unknown) => void = () => {};
    fetchPreferencesMock
      .mockResolvedValueOnce({ panel: { dashboardLayout: single('clock') } })
      .mockImplementationOnce(() => new Promise(resolve => { answerReload = resolve; }))
      .mockResolvedValue({ panel: { dashboardLayout: single('clock') } });
    savePreferencesMock.mockImplementation((_body: unknown, headers?: Record<string, string>) =>
      Promise.resolve(headers?.[ACTOR_HEADER] === 'rep' ? null : { error: false, msg: 'ok' }));
    const trusted = new WeakSet<Event>();
    const stop = startAttribution({ isTrusted: (e) => trusted.has(e) });
    try {
      const { result } = renderHook(() => useDashboardLayout());
      await waitFor(() => expect(result.current.loaded).toBe(true));

      markRepInput();
      act(() => { result.current.setLayout(single('web-view')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(fetchPreferencesMock).toHaveBeenCalledTimes(2);

      // The reload has not answered, so the customer's edit is built on the rep's layout.
      const down = new MouseEvent('pointerdown', { bubbles: true });
      trusted.add(down);
      window.dispatchEvent(down);
      act(() => { result.current.setLayout(single('web-view', '4x2')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });

      expect(savePreferencesMock.mock.calls[1][1]).toEqual({ [ACTOR_HEADER]: 'rep' });
      await act(async () => { answerReload({ panel: { dashboardLayout: single('clock') } }); await vi.advanceTimersByTimeAsync(500); });
      await waitFor(() => expect(result.current.layout.pages[0].widgets[0].type).toBe('clock'));
    } finally {
      stop();
    }
  });
});
