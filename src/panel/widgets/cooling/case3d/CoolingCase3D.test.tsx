import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FanChannel } from '../../../../api/cooling';
import type { CoolingLayout } from '../../../../api/coolingLayout';
import { onOpenBuild } from '../../../../components/views/BuildPage/buildNav';
import { VISUAL_TIME_SCALE } from '../../../../lib/cooling/flow/flowParams';
import { CoolingCase3D } from './CoolingCase3D';
import { createCaseRenderer, type PickHandler } from './coolingCaseRenderer';
import { SETTLING_NOTICE_DELAY_MS, SETTLING_NOTICE_MIN_SHOWN_MS } from './useSettlingNotice';

const h = vi.hoisted(() => ({
  flowSupported: true,
  setup: { record: null as unknown, loaded: false },
  layout: { layout: { directions: {}, bindings: [], tests: [] } as unknown, settled: false, failed: false, edit: vi.fn() },
  devTools: true,
  settlingOnAttach: false,
  patch: vi.fn(),
  pick: { current: null as null | ((key: string | null, x: number, y: number, mods?: { toggle: boolean; add: boolean }) => void) },
  drag: { current: null as null | (() => void) },
  renderers: [] as { setState: ReturnType<typeof vi.fn>; setTemps: ReturnType<typeof vi.fn>; setAnchors: ReturnType<typeof vi.fn>; setSpanListener: ReturnType<typeof vi.fn>; setSettlingListener: ReturnType<typeof vi.fn>; resize: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn>; flowSupported: boolean }[],
}));

vi.mock('../../../../lib/devTools', () => ({ get DEV_TOOLS() { return h.devTools; } }));
vi.mock('../../../../api/pcSetup', async importOriginal => ({ ...(await importOriginal<typeof import('../../../../api/pcSetup')>()), patchPcSetupRadiator: (...args: unknown[]) => h.patch(...args) }));
vi.mock('../../../../hooks/usePcSetupRecord', () => ({ usePcSetupRecord: () => h.setup }));
vi.mock('../../../../hooks/useCoolingLayout', () => ({ useCoolingLayout: () => h.layout }));
vi.mock('./coolingCaseRenderer', () => ({
  createCaseRenderer: vi.fn((_canvas: HTMLCanvasElement, onPick: PickHandler, onDrag?: () => void) => {
    h.pick.current = onPick;
    h.drag.current = onDrag ?? null;
    const r = { setState: vi.fn(), setTemps: vi.fn(), setAnchors: vi.fn(), setSpanListener: vi.fn(), setSettlingListener: vi.fn((l: ((s: boolean) => void) | null) => { if (l && h.settlingOnAttach) l(true); }), resize: vi.fn(), dispose: vi.fn(), get flowSupported() { return h.flowSupported; } };
    h.renderers.push(r);
    return r;
  }),
}));

const caseLayout = (caseModel = 'HYTE Y70') => ({
  caseModel,
  size: [450, 230, 470],
  boxes: [],
  fanSlots: [
    { key: 'front:120:0', position: 'front', size: 120, index: 0, taken: 'fan', box: { min: [0, 10, 10], size: [25, 120, 120] }, axis: [1, 0, 0] },
    { key: 'rear:120:0', position: 'rear', size: 120, index: 0, taken: 'fan', box: { min: [425, 10, 10], size: [25, 120, 120] }, axis: [-1, 0, 0] },
  ],
});
const record = (rev = 1, empty = false, caseModel = 'HYTE Y70') => {
  const layout = caseLayout(caseModel);
  if (empty) layout.fanSlots = layout.fanSlots.map(s => ({ ...s, taken: null as never }));
  return { rev, setup: { version: 1, case: {}, items: [], resolved: { objects: [], caseLayout: layout } } };
};
const channels = [{ id: 'fan-a', name: 'Fan A', rpm: 1500, dutyPercent: 100, maxRpm: 1500 }, { id: 'fan-b', name: 'Fan B', rpm: 1500, dutyPercent: 100, maxRpm: 1500 }] as FanChannel[];

function setLayout(patch: Partial<typeof h.layout>) {
  h.layout = { ...h.layout, ...patch };
}

const ui = (selected: string | null = null, onSelect = vi.fn()) => (
  <CoolingCase3D channels={channels} selectedChannelId={selected} onSelectChannel={onSelect} />
);

const lastState = () => h.renderers[h.renderers.length - 1].setState.mock.calls.at(-1)?.[0];

beforeEach(() => {
  h.setup = { record: null, loaded: false };
  h.layout = { layout: { directions: {}, bindings: [], tests: [] }, settled: false, failed: false, edit: vi.fn() };
  h.renderers.length = 0;
  h.patch = vi.fn();
  h.devTools = true;
  h.flowSupported = true;
  vi.mocked(createCaseRenderer).mockClear();
  globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
});

describe('CoolingCase3D renderer lifecycle', () => {
  it('draws when the setup answers before the cooling layout', () => {
    h.setup = { record: record(), loaded: true };
    const { rerender } = render(ui());
    expect(createCaseRenderer).not.toHaveBeenCalled();
    setLayout({ settled: true });
    rerender(ui());
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
    expect(lastState().layout.fanSlots).toHaveLength(2);
  });

  it('draws when the cooling layout answers before the setup', () => {
    setLayout({ settled: true });
    const { rerender } = render(ui());
    expect(createCaseRenderer).not.toHaveBeenCalled();
    h.setup = { record: record(), loaded: true };
    rerender(ui());
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
    expect(lastState().directions).toEqual({ 'front:120:0': 'intake', 'rear:120:0': 'exhaust' });
  });

  it('still draws the case with default directions and a notice when the layout fails', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, failed: true });
    render(ui());
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
    expect(screen.getByText('cooling.case3d.layoutError')).toBeTruthy();
    expect(lastState().directions['rear:120:0']).toBe('exhaust');
  });

  it('keeps one renderer when a setup ping changes nothing it draws', () => {
    h.setup = { record: record(1), loaded: true };
    setLayout({ settled: true });
    const { rerender } = render(ui());
    const first = lastState().layout;
    h.setup = { record: record(2), loaded: true };
    rerender(ui());
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
    expect(h.renderers[0].dispose).not.toHaveBeenCalled();
    expect(lastState().layout).toBe(first);
  });

  it('updates the scene in place when a direction changes', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    const { rerender } = render(ui());
    setLayout({ layout: { directions: { 'front:120:0': 'exhaust' }, bindings: [], tests: [] } });
    rerender(ui());
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
    expect(lastState().directions['front:120:0']).toBe('exhaust');
  });

  it('disposes one renderer per mount across 20 view toggles', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    for (let i = 0; i < 20; i++) render(ui()).unmount();
    expect(createCaseRenderer).toHaveBeenCalledTimes(20);
    expect(h.renderers.every(r => r.dispose.mock.calls.length === 1)).toBe(true);
  });

  it('shows the airflow notice with no case layout', () => {
    h.setup = { record: { rev: 1, setup: { resolved: { objects: [] }, items: [] } }, loaded: true };
    setLayout({ settled: true });
    render(ui());
    expect(screen.getByText('cooling.case3d.unsupported.title')).toBeTruthy();
    expect(createCaseRenderer).not.toHaveBeenCalled();
  });
});

describe('CoolingCase3D airflow case gate', () => {
  const mount = (caseModel: string | null) => {
    h.setup = { record: caseModel === null ? { rev: 1, setup: { version: 1, case: {}, items: [], resolved: { objects: [], caseLayout: { ...caseLayout(), caseModel: undefined } } } } : record(1, false, caseModel), loaded: true };
    setLayout({ settled: true });
    return render(ui());
  };

  it.each(['HYTE Y70', 'HYTE Y50', 'HYTE X50'])('runs the view for %s', name => {
    mount(name);
    expect(screen.queryByText('cooling.case3d.unsupported.title')).toBeNull();
    expect(screen.getByRole('img', { name: 'cooling.case3d.canvas' })).toBeTruthy();
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
  });

  it('docks the unsupported notice at the top of the pane', () => {
    mount('HYTE Y60');
    expect(screen.getByText('cooling.case3d.unsupported.title').closest('[role="status"]')!.className).toContain('notice');
  });

  it.each(['HYTE Y60', 'HYTE X50 Air', 'Lian Li O11 Dynamic', null])('shows only the notice for %s and builds no renderer', name => {
    mount(name);
    expect(screen.getByText('cooling.case3d.unsupported.title')).toBeTruthy();
    expect(screen.getByText('cooling.case3d.unsupported.hint')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'cooling.case3d.canvas' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'cooling.case3d.stats.label' })).toBeNull();
    expect(createCaseRenderer).not.toHaveBeenCalled();
  });

  it('opens Build from the notice', () => {
    const opened = vi.fn();
    const off = onOpenBuild(opened);
    mount('HYTE Y60');
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.empty.action' }));
    off();
    expect(opened).toHaveBeenCalledWith(encodeURIComponent('/builder'));
  });

  it('enables when a supported case arrives and disposes when it leaves', () => {
    const { rerender } = mount('HYTE Y60');
    expect(createCaseRenderer).not.toHaveBeenCalled();
    h.setup = { record: record(2, false, 'HYTE Y50'), loaded: true };
    rerender(ui());
    expect(screen.queryByText('cooling.case3d.unsupported.title')).toBeNull();
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
    const live = h.renderers[0];
    expect(live.dispose).not.toHaveBeenCalled();
    h.setup = { record: record(3, false, 'HYTE Y60'), loaded: true };
    rerender(ui());
    expect(live.dispose).toHaveBeenCalledTimes(1);
    expect(screen.getByText('cooling.case3d.unsupported.title')).toBeTruthy();
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
  });
});

describe('CoolingCase3D device dropdown', () => {
  const mountReady = (selected: string | null, bindings: CoolingLayout['bindings'] = [], onSelect = vi.fn()) => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    render(ui(selected, onSelect));
    return onSelect;
  };
  const open = () => {
    act(() => h.pick.current?.('front:120:0', 10, 10));
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.product.source' }));
  };
  const mutate = () => h.layout.edit.mock.calls.at(-1)![0] as (l: CoolingLayout) => CoolingLayout;
  const base = (bindings: CoolingLayout['bindings']): CoolingLayout => ({ directions: {}, bindings, tests: [] });

  it('titles an unlinked fan by its position', () => {
    mountReady(null, [{ channelId: 'none', slotKeys: ['front:120:0'] }]);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(screen.getByRole('dialog').textContent).toContain('cooling.case3d.position.front');
  });

  it('shows a fan with no link of its own as simulated at the default speed, with its slider', () => {
    mountReady(null);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(screen.getByRole('dialog').textContent).toContain('cooling.case3d.sim.fan');
    const slider = screen.getByRole('slider', { name: 'cooling.case3d.sim.speed' }) as HTMLInputElement;
    expect(slider.value).toBe('500');
  });

  it('titles a linked fan by the device name from the left-hand list', () => {
    mountReady(null, [{ channelId: 'fan-b', slotKeys: ['front:120:0'] }]);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(screen.getByRole('dialog').textContent).toContain('Fan B');
  });

  it('lists every device by its name, with a no-fan-linked entry first', () => {
    mountReady(null);
    open();
    const names = screen.getAllByRole('option').map(o => o.textContent);
    expect(names[0]).toContain('cooling.case3d.noneLinked');
    expect(names.join('|')).toContain('Fan A');
    expect(names.join('|')).toContain('Fan B');
  });

  it('links the chosen device to this fan at once', () => {
    mountReady(null);
    open();
    fireEvent.click(screen.getByRole('option', { name: /Fan A/ }));
    expect(mutate()(base([])).bindings).toEqual([{ channelId: 'fan-a', slotKeys: ['front:120:0'] }]);
  });

  it('replaces the device this fan had', () => {
    mountReady(null, [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }]);
    open();
    fireEvent.click(screen.getByRole('option', { name: /Fan B/ }));
    expect(mutate()(base([{ channelId: 'fan-a', slotKeys: ['front:120:0'] }])).bindings).toEqual([{ channelId: 'fan-b', slotKeys: ['front:120:0'] }]);
  });

  it('unlinks with the no-fan-linked entry', () => {
    mountReady(null, [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }]);
    open();
    fireEvent.click(screen.getByRole('option', { name: /cooling\.case3d\.noneLinked/ }));
    // An installed fan has a derived default, so unlinking it stores the none marker.
    expect(mutate()(base([{ channelId: 'fan-a', slotKeys: ['front:120:0'] }])).bindings).toEqual([{ channelId: 'none', slotKeys: ['front:120:0'] }]);
  });

  describe('with several fans selected', () => {
    const pickTwo = () => {
      act(() => h.pick.current?.('front:120:0', 10, 10));
      act(() => h.pick.current?.('rear:120:0', 20, 20, { toggle: true, add: false }));
    };

    it('titles the shared controls by the count and tells the renderer every chosen fan', () => {
      mountReady(null);
      pickTwo();
      expect(screen.getByRole('dialog').textContent).toContain('cooling.case3d.multi.title');
      expect([...lastState().selected]).toEqual(['front:120:0', 'rear:120:0']);
    });

    it('leaves the direction undecided when the fans disagree, and sets all of them with one update', () => {
      mountReady(null);
      pickTwo();
      // The front fan takes air in and the rear one blows out by default.
      const chips = screen.getAllByRole('radio').filter(r => ['intake', 'exhaust'].includes(r.getAttribute('data-chip-key') ?? ''));
      expect(chips).toHaveLength(2);
      expect(chips.some(r => r.getAttribute('aria-checked') === 'true')).toBe(false);
      expect(chips.every(r => r.getAttribute('data-partial') === 'true')).toBe(true);
      fireEvent.click(screen.getByRole('radio', { name: /cooling\.case3d\.direction\.exhaust/ }));
      expect(h.layout.edit).toHaveBeenCalledTimes(1);
      const directions = mutate()(base([])).directions;
      expect(directions['front:120:0']).toBe('exhaust');
    });

    it('shows the mixed placeholder in the device list when the fans have different devices', () => {
      mountReady(null, [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }, { channelId: 'fan-b', slotKeys: ['rear:120:0'] }]);
      pickTwo();
      expect(screen.getByRole('button', { name: 'cooling.case3d.device.label' }).textContent).toContain('common.mixed');
    });

    it('links one device to every chosen fan in one update', () => {
      mountReady(null);
      pickTwo();
      fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.device.label' }));
      fireEvent.click(screen.getByRole('option', { name: /Fan A/ }));
      expect(h.layout.edit).toHaveBeenCalledTimes(1);
      expect(mutate()(base([])).bindings).toEqual([{ channelId: 'fan-a', slotKeys: ['front:120:0', 'rear:120:0'] }]);
    });

    it('keeps the controls open for a press on the canvas, which the renderer turns into a pick', () => {
      mountReady(null);
      act(() => h.pick.current?.('front:120:0', 10, 10));
      const canvas = screen.getByRole('img', { name: 'cooling.case3d.canvas' });
      fireEvent.pointerDown(canvas);
      fireEvent.mouseDown(canvas);
      expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('saves a dragged simulated speed for every chosen fan in one update', async () => {
      const sim = [{ channelId: 'sim:1000', slotKeys: ['front:120:0', 'rear:120:0'] }];
      mountReady(null, sim);
      pickTwo();
      const slider = screen.getByRole('slider', { name: 'cooling.case3d.sim.speed' });
      fireEvent.change(slider, { target: { value: '2100' } });
      fireEvent.keyUp(slider);
      await act(async () => { await new Promise(r => setTimeout(r, 0)); });
      expect(h.layout.edit).toHaveBeenCalledTimes(1);
      expect(mutate()(base(sim)).bindings).toEqual([{ channelId: 'sim:2100', slotKeys: ['front:120:0', 'rear:120:0'] }]);
    });

    it('closes the controls when the view is dragged, and keeps a Ctrl press a pick', () => {
      mountReady(null);
      pickTwo();
      expect(screen.getByRole('dialog')).toBeTruthy();
      act(() => h.drag.current?.());
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('clears on a press on nothing', () => {
      mountReady(null);
      pickTwo();
      act(() => h.pick.current?.(null, 5, 5));
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('marks a device already on another fan and adds this fan to it, keeping the other', () => {
    const start = [{ channelId: 'fan-b', slotKeys: ['rear:120:0'] }];
    mountReady(null, start);
    open();
    const entry = screen.getByRole('option', { name: /Fan B/ });
    expect(entry.textContent).toContain('cooling.case3d.linkedToOne');
    fireEvent.click(entry);
    expect(mutate()(base(start)).bindings).toEqual([{ channelId: 'fan-b', slotKeys: ['rear:120:0', 'front:120:0'] }]);
  });

  it('keeps a device\'s several fans when one of them is unlinked', () => {
    const start = [{ channelId: 'fan-b', slotKeys: ['rear:120:0', 'front:120:0'] }];
    mountReady(null, start);
    open();
    fireEvent.click(screen.getByRole('option', { name: /cooling\.case3d\.noneLinked/ }));
    expect(mutate()(base(start)).bindings).toEqual([{ channelId: 'fan-b', slotKeys: ['rear:120:0'] }, { channelId: 'none', slotKeys: ['front:120:0'] }]);
  });

  it('disables a device whose binding is full, unless it already holds this fan', () => {
    const full = Array.from({ length: 16 }, (_, i) => `other:${i}`);
    mountReady(null, [{ channelId: 'fan-b', slotKeys: full }]);
    open();
    expect(screen.getByRole('option', { name: /Fan B/ }).getAttribute('aria-disabled')).toBe('true');
  });

  it('selects the device of a linked fan in the list and opens the fan\'s controls, without editing anything', () => {
    const onSelect = mountReady(null, [{ channelId: 'fan-b', slotKeys: ['rear:120:0'] }]);
    act(() => h.pick.current?.('rear:120:0', 10, 10));
    expect(onSelect).toHaveBeenCalledWith('fan-b');
    expect(h.layout.edit).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('CoolingCase3D radiator fans', () => {
  const radiatorRecord = () => ({
    rev: 1,
    setup: {
      version: 1, case: {}, items: [],
      resolved: {
        objects: [],
        caseLayout: {
          caseModel: 'HYTE Y70',
          size: [450, 230, 470],
          boxes: [{ slot: 'cooler', role: 'part', min: [60, 400, 40], size: [360, 52, 120], fans: { axis: 'y', side: 'min', count: 3, diameter: 114, bothSides: true } }],
          fanSlots: [{ key: 'top:360:0', position: 'top', size: 360, index: 0, taken: 'radiator', box: { min: [60, 400, 40], size: [360, 52, 120] }, axis: [0, -1, 0], radiator: { fanCount: 3 } }],
        },
      },
    },
  });
  const base = (bindings: CoolingLayout['bindings']): CoolingLayout => ({ directions: {}, bindings, tests: [] });

  it('stores the none marker when the second fan of a radiator is unlinked, and leaves the first fan on its device', () => {
    const start = [{ channelId: 'fan-a', slotKeys: ['rad:0'] }, { channelId: 'fan-b', slotKeys: ['rad:1'] }];
    h.setup = { record: radiatorRecord(), loaded: true };
    setLayout({ settled: true, layout: base(start) });
    render(ui());
    act(() => h.pick.current?.('rad:1', 10, 10));
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.product.source' }));
    fireEvent.click(screen.getByRole('option', { name: /cooling\.case3d\.noneLinked/ }));
    const next = (h.layout.edit.mock.calls.at(-1)![0] as (l: CoolingLayout) => CoolingLayout)(base(start)).bindings;
    expect(next).toContainEqual({ channelId: 'none', slotKeys: ['rad:1'] });
    expect(next).toContainEqual({ channelId: 'fan-a', slotKeys: ['rad:0'] });
    expect(next.some(b => b.channelId === 'fan-b')).toBe(false);
  });
});

describe('CoolingCase3D radiator position', () => {
  const topBox = { slot: 'cooler', role: 'part', min: [60, 400, 40], size: [360, 52, 120], fans: { axis: 'y', side: 'min', count: 3, diameter: 114, bothSides: true } };
  const rightBox = { slot: 'cooler', role: 'part', min: [20, 60, 250], size: [120, 360, 52], fans: { axis: 'z', side: 'min', count: 3, diameter: 114, bothSides: true } };
  const slots = (taken: 'radiator' | null, key: string) => ({ key, position: key.split(':')[0], size: 120, index: 0, taken, box: { min: [0, 0, 0], size: [10, 10, 10] }, axis: [0, -1, 0] });
  const radiatorRecord = (rev = 4) => ({
    rev,
    setup: {
      version: 1, case: {}, items: [],
      resolved: {
        objects: [],
        caseLayout: {
          caseModel: 'HYTE Y70',
          size: [450, 230, 470],
          boxes: [topBox],
          fanSlots: [slots('radiator', 'top:120:0'), slots(null, 'right:120:0')],
          radiatorMount: 'top',
          radiatorOptions: [
            { mount: 'top', box: topBox, radiator: ['top:120:0'], fans: [] },
            { mount: 'right', box: rightBox, radiator: ['right:120:0'], fans: [] },
          ],
        },
      },
    },
  });
  const open = () => {
    h.setup = { record: radiatorRecord(), loaded: true };
    setLayout({ settled: true });
    render(ui());
    act(() => h.pick.current?.('rad:0', 10, 10));
  };

  it('offers the options on a radiator fan only', () => {
    open();
    expect(screen.getByRole('radio', { name: 'cooling.case3d.position.right' })).toBeTruthy();
    act(() => h.pick.current?.(null, 0, 0));
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(screen.queryByRole('radio', { name: 'cooling.case3d.position.right' })).toBeNull();
  });

  it('sends the record rev and the mount, and moves the view before the service pings', async () => {
    h.patch.mockResolvedValue({ kind: 'saved', rev: 5 });
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'cooling.case3d.position.right' }));
    expect(h.patch).toHaveBeenCalledWith(4, 'right');
    expect(lastState().layout.radiatorMount).toBe('right');
    await act(async () => {});
    expect(lastState().layout.radiatorMount).toBe('right');
  });

  it('calls the history hook once before a move', async () => {
    h.patch.mockResolvedValue({ kind: 'saved', rev: 5 });
    h.setup = { record: radiatorRecord(), loaded: true };
    setLayout({ settled: true });
    const before = vi.fn();
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} onBeforeEdit={before} />);
    act(() => h.pick.current?.('rad:0', 10, 10));
    fireEvent.click(screen.getByRole('radio', { name: 'cooling.case3d.position.right' }));
    await act(async () => {});
    expect(before).toHaveBeenCalledTimes(1);
    expect(before).toHaveBeenCalledWith('mount');
  });

  it('retries once on a stale rev with the returned rev', async () => {
    h.patch.mockResolvedValueOnce({ kind: 'conflict', record: radiatorRecord(9) }).mockResolvedValueOnce({ kind: 'saved', rev: 10 });
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'cooling.case3d.position.right' }));
    await act(async () => {});
    expect(h.patch.mock.calls).toEqual([[4, 'right'], [9, 'right']]);
    expect(screen.queryByText('cooling.case3d.radiator.error')).toBeNull();
  });

  const click = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));

  it('lets only the latest of two quick moves write, retry and set the view', async () => {
    let finishFirst: (v: unknown) => void = () => {};
    h.patch
      .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
      .mockResolvedValueOnce({ kind: 'conflict', record: { ...radiatorRecord(5), setup: { ...radiatorRecord(5).setup, case: { radiatorMount: 'right' } } } })
      .mockResolvedValueOnce({ kind: 'saved', rev: 6 });
    open();
    click('cooling.case3d.position.right');
    click('cooling.case3d.position.top');
    await act(async () => {});
    expect(h.patch.mock.calls).toEqual([[4, 'right'], [4, 'top'], [5, 'top']]);
    await act(async () => { finishFirst({ kind: 'saved', rev: 5 }); });
    expect(lastState().layout.radiatorMount).toBe('top');
    expect(screen.queryByText('cooling.case3d.radiator.error')).toBeNull();
  });

  it('adopts a mount Build changed meanwhile instead of overwriting it on a stale rev', async () => {
    h.patch.mockResolvedValueOnce({ kind: 'conflict', record: { ...radiatorRecord(5), setup: { ...radiatorRecord(5).setup, case: { radiatorMount: 'top' } } } });
    open();
    click('cooling.case3d.position.right');
    await act(async () => {});
    expect(h.patch).toHaveBeenCalledTimes(1);
    expect(lastState().layout.radiatorMount).toBe('top');
  });

  it('opens position chips alone from a pick of the radiator box, for a radiator with no fans', () => {
    h.setup = { record: radiatorRecord(), loaded: true };
    setLayout({ settled: true });
    render(ui());
    act(() => h.pick.current?.('radiator', 10, 10));
    expect(screen.getByRole('radio', { name: 'cooling.case3d.position.right' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'cooling.case3d.device.label' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'cooling.case3d.direction.intake' })).toBeNull();
  });

  it('clears the error when the controls close', async () => {
    h.patch.mockResolvedValue({ kind: 'unreachable' });
    open();
    click('cooling.case3d.position.right');
    await act(async () => {});
    expect(screen.getByText('cooling.case3d.radiator.error')).toBeTruthy();
    act(() => h.pick.current?.(null, 0, 0));
    expect(screen.queryByText('cooling.case3d.radiator.error')).toBeNull();
  });

  it('reverts the view and shows an error when the write fails', async () => {
    h.patch.mockResolvedValue({ kind: 'unreachable' });
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'cooling.case3d.position.right' }));
    await act(async () => {});
    expect(screen.getByText('cooling.case3d.radiator.error')).toBeTruthy();
    expect(lastState().layout.radiatorMount).toBe('top');
  });
});

describe('CoolingCase3D saved view choices', () => {
  it('follows the saved flow mode and collision shapes when they change after mount', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    const view = (mode?: 'both' | 'case' | 'airflow', collisions?: boolean) => <CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} flowMode={mode} collisionShapes={collisions} />;
    const { rerender } = render(view('both', false));
    expect(lastState().showCase).toBe(true);
    rerender(view('airflow', false));
    expect(lastState().showCase).toBe(false);
    rerender(view('case', true));
    expect(lastState().showCase).toBe(true);
    expect(lastState().flowOptions.collisions).toBe(true);
  });
});

describe('CoolingCase3D device menu and simulated speed edge cases', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `fan-${i}`, name: `Fan ${i}`, rpm: 1500, dutyPercent: 100, maxRpm: 1500 })) as FanChannel[];
  const mountMany = () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={many} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.product.source' }));
  };

  it('keeps the controls open when the search field of a long device list is pressed', () => {
    mountMany();
    fireEvent.mouseDown(screen.getByRole('combobox'));
    expect(screen.queryByRole('dialog')).toBeTruthy();
  });

  it('closes only the device menu on Escape in the search field', () => {
    mountMany();
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeTruthy();
  });

  const simStart = [{ channelId: 'sim:1500', slotKeys: ['front:120:0', 'rear:120:0'] }];
  const mountSim = () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings: simStart, tests: [] } });
    render(ui());
    act(() => h.pick.current?.('front:120:0', 10, 10));
  };

  it('drops an unsaved speed when another fan is chosen', () => {
    mountSim();
    const before = lastState().flow.fanCfm['front:120:0'];
    fireEvent.change(screen.getByRole('slider', { name: 'cooling.case3d.sim.speed' }), { target: { value: '2100' } });
    expect(lastState().flow.fanCfm['front:120:0']).toBeGreaterThan(before);
    act(() => h.pick.current?.('rear:120:0', 20, 20));
    expect(lastState().flow.fanCfm['front:120:0']).toBe(before);
    expect(h.layout.edit).not.toHaveBeenCalled();
  });

  it('saves nothing when the slider is released at the stored speed', async () => {
    mountSim();
    fireEvent.keyUp(screen.getByRole('slider', { name: 'cooling.case3d.sim.speed' }));
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(h.layout.edit).not.toHaveBeenCalled();
  });
});

describe('CoolingCase3D airflow controls', () => {
  const mountReady = () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    return render(ui());
  };

  it('passes the flow input with every fan cfm and the default options: particles on and solids off', () => {
    mountReady();
    const state = lastState();
    expect(state.flow.layout.fanSlots).toHaveLength(2);
    expect(Object.keys(state.flow.fanCfm).sort()).toEqual(['front:120:0', 'rear:120:0']);
    // No fan is linked, so both run at the simulated default speed.
    expect(state.flow.fanCfm['front:120:0']).toBeGreaterThan(0);
    expect(state.flow.fanCfm['rear:120:0']).toBeGreaterThan(0);
    expect(new Set(state.simulated)).toEqual(new Set(['front:120:0', 'rear:120:0']));
    expect(state.flowOptions).toEqual({ particles: true, collisions: false, grid: false, heat: false, speed: 0.6, timeScale: VISUAL_TIME_SCALE });
  });

  it('keeps the flow input when a setup ping changes nothing it reads', () => {
    h.setup = { record: record(1), loaded: true };
    setLayout({ settled: true });
    const { rerender } = render(ui());
    const first = lastState().flow;
    h.setup = { record: record(2), loaded: true };
    rerender(ui());
    expect(lastState().flow).toBe(first);
  });

  it('sends a new flow input when a direction changes', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    const { rerender } = render(ui());
    const first = lastState().flow;
    setLayout({ layout: { directions: { 'front:120:0': 'exhaust' }, bindings: [], tests: [] } });
    rerender(ui());
    expect(lastState().flow).not.toBe(first);
    expect(lastState().flow.directions['front:120:0']).toBe('exhaust');
  });

  it('has no speed slider and a fixed normal speed', () => {
    mountReady();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(lastState().flowOptions).toEqual({ particles: true, collisions: false, grid: false, heat: false, speed: 0.6, timeScale: VISUAL_TIME_SCALE });
  });

  it('switches between case and airflow, and reports the choice to be remembered', () => {
    const onMode = vi.fn();
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} onFlowModeChange={onMode} />);
    expect(lastState().showCase).toBe(true);
    expect(lastState().flowOptions.particles).toBe(true);
    const pick = (name: string) => fireEvent.click(within(screen.getByRole('radiogroup', { name: 'cooling.case3d.flow.mode.label' })).getByText(name));
    pick('cooling.case3d.flow.mode.case');
    expect(lastState().showCase).toBe(true);
    expect(lastState().flowOptions.particles).toBe(false);
    pick('cooling.case3d.flow.mode.airflow');
    expect(lastState().showCase).toBe(false);
    expect(lastState().flowOptions.particles).toBe(true);
    expect(onMode).toHaveBeenLastCalledWith('airflow');
  });

  it('overlays the temperature legend on the canvas, so showing or hiding it leaves the toolbar as it is', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const canvas = screen.getByRole('img', { name: 'cooling.case3d.canvas' });
    const legend = () => screen.queryByRole('group', { name: /cooling\.case3d\.flow\.legend/ });
    const toolbar = screen.getByRole('group', { name: 'cooling.case3d.flow.controls' });
    const row = toolbar.parentElement as HTMLElement;
    expect(legend()).not.toBeNull();
    expect(canvas.parentElement!.contains(legend())).toBe(true);
    expect(row.contains(legend())).toBe(false);
    expect(row.children.length).toBeGreaterThan(0);
  });

  it('shows the legend with the heat volume toggle beside it in every display mode', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const toolbar = screen.getByRole('group', { name: 'cooling.case3d.flow.controls' });
    for (const mode of ['case', 'airflow', 'both']) {
      const label = within(screen.getByRole('radiogroup', { name: 'cooling.case3d.flow.mode.label' })).queryByText(`cooling.case3d.flow.mode.${mode}`);
      if (label) fireEvent.click(label);
      const legend = screen.getByRole('group', { name: /cooling\.case3d\.flow\.legend/ });
      const heat = screen.getByRole('switch', { name: 'cooling.case3d.flow.heat' });
      expect(legend.parentElement!.contains(heat)).toBe(true);
      expect(toolbar.contains(heat)).toBe(false);
    }
  });

  it('puts the heat volume pill beside the legend, inside the frame with dev tools off', () => {
    h.devTools = false;
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const frame = screen.getByRole('img', { name: 'cooling.case3d.canvas' }).parentElement as HTMLElement;
    const heat = screen.getByRole('switch', { name: 'cooling.case3d.flow.heat' });
    expect(frame.contains(heat)).toBe(true);
    const legend = screen.getByRole('group', { name: /cooling\.case3d\.flow\.legend/ });
    expect(legend.parentElement!.contains(heat)).toBe(true);
    expect(legend.compareDocumentPosition(heat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens in the remembered mode', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} flowMode="airflow" />);
    expect(lastState().showCase).toBe(false);
  });

  it('labels the legend ends with the real air temperatures, and follows the span the renderer reports', () => {
    mountReady();
    expect(screen.getByText('22 °C')).toBeTruthy();
    expect(screen.getByText('37 °C')).toBeTruthy();
    const listener = h.renderers[h.renderers.length - 1].setSpanListener.mock.calls.find(c => typeof c[0] === 'function')![0] as (k: number) => void;
    act(() => listener(3.4));
    expect(screen.getByText('25.4 °C')).toBeTruthy();
  });

  it('says so when the graphics setup cannot run the simulation', () => {
    h.flowSupported = false;
    mountReady();
    expect(screen.getByText('cooling.case3d.flow.unsupported')).toBeTruthy();
    expect(screen.queryByText('22 °C')).toBeNull();
  });
});

describe('CoolingCase3D slots bound to a cooling device', () => {
  const mountEmpty = (bindings: CoolingLayout['bindings']) => {
    h.setup = { record: record(1, true), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    return render(ui());
  };

  it('treats a bound empty slot as an installed fan: drawn, in the flow input, and no no-fans note', () => {
    mountEmpty([{ channelId: 'fan-a', slotKeys: ['front:120:0'] }]);
    const state = lastState();
    expect(state.layout.fanSlots.find((s: { key: string }) => s.key === 'front:120:0').taken).toBe('fan');
    expect(state.layout.fanSlots.find((s: { key: string }) => s.key === 'rear:120:0').taken).toBeNull();
    expect(state.flow.fanCfm['front:120:0']).toBeGreaterThan(0);
    expect(Object.keys(state.flow.fanCfm)).toEqual(['front:120:0']);
    expect(screen.queryByText('cooling.case3d.noFans')).toBeNull();
  });

  it('shows the no-fans note when no slot is taken or bound, and again once the last binding goes', () => {
    const { rerender } = mountEmpty([{ channelId: 'fan-a', slotKeys: ['front:120:0'] }]);
    expect(screen.queryByText('cooling.case3d.noFans')).toBeNull();
    setLayout({ layout: { directions: {}, bindings: [], tests: [] } });
    rerender(ui());
    expect(screen.getByText('cooling.case3d.noFans')).toBeTruthy();
    expect(lastState().flow).toBeNull();
  });

  it('ignores a binding to a device that is not in the list', () => {
    mountEmpty([{ channelId: 'gone', slotKeys: ['front:120:0'] }]);
    expect(screen.getByText('cooling.case3d.noFans')).toBeTruthy();
  });
});

describe('CoolingCase3D overlapping mounts', () => {
  it('draws one fan for a 120 and a 140 mm slot at the same mount and links without adding one', () => {
    const layout = {
      caseModel: 'HYTE Y70',
      size: [470, 320, 487],
      boxes: [],
      fanSlots: [
        { key: 'top:120:1', position: 'top', size: 120, index: 1, taken: null, box: { min: [193, 450, 58], size: [120, 25, 120] }, axis: [0, -1, 0] },
        { key: 'top:140:0', position: 'top', size: 140, index: 0, taken: null, box: { min: [170, 450, 48], size: [140, 25, 140] }, axis: [0, -1, 0] },
      ],
    };
    h.setup = { record: { rev: 1, setup: { version: 1, case: {}, items: [], resolved: { objects: [], caseLayout: layout } } }, loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings: [{ channelId: 'fan-a', slotKeys: ['top:120:1'] }, { channelId: 'fan-b', slotKeys: ['top:140:0'] }], tests: [] } });
    render(ui());
    const state = lastState();
    expect(state.layout.fanSlots).toHaveLength(1);
    expect(state.layout.fanSlots[0].taken).toBe('fan');
    expect(Object.keys(state.flow.fanCfm)).toHaveLength(1);
    expect([...state.bound]).toEqual([state.layout.fanSlots[0].key]);
  });
});

describe('CoolingCase3D live fan speed', () => {
  const rpmChannels = (rpmA: number) => [{ id: 'fan-a', name: 'Fan A', rpm: rpmA, dutyPercent: 50, maxRpm: 1500 }, { id: 'fan-b', name: 'Fan B', rpm: 1500, dutyPercent: 100, maxRpm: 1500 }] as FanChannel[];
  const mount = (rpm: number, bindings: CoolingLayout['bindings']) => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    return render(<CoolingCase3D channels={rpmChannels(rpm)} selectedChannelId={null} onSelectChannel={vi.fn()} />);
  };

  it('runs a bound fan at its live share and an unbound one idle', () => {
    mount(750, [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }, { channelId: 'fan-b', slotKeys: ['rear:120:0'] }]);
    const cfm = lastState().flow.fanCfm as Record<string, number>;
    expect(cfm['front:120:0']).toBeLessThan(cfm['rear:120:0'] * 0.8);
    cleanup();
    mount(750, [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }]);
    expect((lastState().flow.fanCfm as Record<string, number>)['rear:120:0']).toBeGreaterThan(0);
    cleanup();
    mount(750, [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }, { channelId: 'none', slotKeys: ['rear:120:0'] }]);
    expect((lastState().flow.fanCfm as Record<string, number>)['rear:120:0']).toBe(0);
  });

  it('starts and stops a fan in place when a device is linked and unlinked', () => {
    h.setup = { record: record(), loaded: true };
    const withBinding = (bindings: CoolingLayout['bindings']) => ({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    setLayout(withBinding([{ channelId: 'none', slotKeys: ['front:120:0'] }]));
    const { rerender } = render(<CoolingCase3D channels={rpmChannels(1500)} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const idle = lastState();
    expect(idle.flow.fanCfm['front:120:0']).toBe(0);
    setLayout(withBinding([{ channelId: 'sim:1500', slotKeys: ['front:120:0'] }]));
    rerender(<CoolingCase3D channels={rpmChannels(1500)} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const running = lastState();
    expect(running.flow.fanCfm['front:120:0']).toBeGreaterThan(0);
    setLayout(withBinding([{ channelId: 'none', slotKeys: ['front:120:0'] }]));
    rerender(<CoolingCase3D channels={rpmChannels(1500)} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    expect(lastState().flow.fanCfm['front:120:0']).toBe(0);
    expect(vi.mocked(createCaseRenderer)).toHaveBeenCalledTimes(1);
    expect(running.layout).toEqual(idle.layout);
  });

  it('gives a stopped bound fan no flow', () => {
    mount(0, [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }]);
    const cfm = lastState().flow.fanCfm as Record<string, number>;
    expect(cfm['front:120:0']).toBe(0);
    expect(screen.queryByText('cooling.case3d.noFans')).toBeNull();
  });

  it('gives a simulated fan and a real channel at the same rpm with no top speed identical flow', () => {
    const real = [{ id: 'real', name: 'Real', rpm: 500, dutyPercent: 20 }] as FanChannel[];
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings: [{ channelId: 'real', slotKeys: ['front:120:0'] }], tests: [] } });
    const first = render(<CoolingCase3D channels={real} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const realFlow = lastState().flow;
    first.unmount();
    setLayout({ settled: true, layout: { directions: {}, bindings: [{ channelId: 'sim:500', slotKeys: ['front:120:0'] }], tests: [] } });
    render(<CoolingCase3D channels={[]} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const simFlow = lastState().flow;
    expect(simFlow.fanCfm['front:120:0']).toBeGreaterThan(0);
    expect(simFlow.fanCfm).toEqual(realFlow.fanCfm);
    expect(simFlow.ventCfm).toBe(realFlow.ventCfm);
    expect(simFlow.referenceCfm).toBe(realFlow.referenceCfm);
  });

  it('moves the flow with a simulated speed without restarting the renderer or the layout', () => {
    h.setup = { record: record(), loaded: true };
    const slider = (id: string) => ({ settled: true, layout: { directions: {}, bindings: [{ channelId: id, slotKeys: ['front:120:0'] }], tests: [] } });
    setLayout(slider('sim:500'));
    const { rerender } = render(<CoolingCase3D channels={[]} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const low = lastState();
    setLayout(slider('sim:2500'));
    rerender(<CoolingCase3D channels={[]} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const high = lastState();
    expect(vi.mocked(createCaseRenderer)).toHaveBeenCalledTimes(1);
    expect(high.layout).toEqual(low.layout);
    expect(high.flow.fanCfm['front:120:0']).toBeGreaterThan(low.flow.fanCfm['front:120:0']);
  });

  it('does not send a new flow input for tach jitter, but does for a real speed change', () => {
    const bindings = [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }];
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    const { rerender } = render(<CoolingCase3D channels={rpmChannels(1000)} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const first = lastState().flow;
    rerender(<CoolingCase3D channels={rpmChannels(1015)} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    expect(lastState().flow).toBe(first);
    rerender(<CoolingCase3D channels={rpmChannels(500)} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    expect(lastState().flow).not.toBe(first);
  });
});

describe('CoolingCase3D dark scope', () => {
  it('keeps the canvas, popover and device menu in a dark scope under the light theme', () => {
    document.documentElement.setAttribute('data-theme', 'light');
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(ui());
    const scope = screen.getByRole('img', { name: 'cooling.case3d.canvas' }).closest('[data-theme]') as HTMLElement;
    expect(scope.getAttribute('data-theme')).toBe('dark');
    expect(scope.style.getPropertyValue('--accent')).toBe('inherit');
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(screen.getByRole('dialog').closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.product.source' }));
    expect(screen.getByRole('listbox').closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
    document.documentElement.removeAttribute('data-theme');
  });
});

describe('CoolingCase3D popover bounds', () => {
  it('keeps the popover inside the canvas box for a fan at the right edge', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    const { container } = render(ui());
    const viewport = container.querySelector('[data-theme="dark"]') as HTMLElement;
    viewport.getBoundingClientRect = () => ({ left: 100, right: 500, top: 50, bottom: 450, width: 400, height: 400, x: 100, y: 50, toJSON: () => ({}) });
    const anchor = viewport.querySelector('div[style*="left"]') as HTMLElement;
    anchor.getBoundingClientRect = () => ({ left: 495, right: 495, top: 200, bottom: 200, width: 0, height: 0, x: 495, y: 200, toJSON: () => ({}) });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 224 });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 120 });
    act(() => h.pick.current?.('rear:120:0', 395, 150));
    const pop = screen.getByRole('dialog');
    expect(parseFloat(pop.style.left) + 224).toBeLessThanOrEqual(500);
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetWidth;
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetHeight;
  });
});

describe('CoolingCase3D info button', () => {
  it('holds the how-to text behind an info button inside the dark scope, not as a line', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(ui());
    expect(screen.queryByText('cooling.case3d.model.detail')).toBeNull();
    const button = screen.getByRole('button', { name: 'cooling.case3d.model.label' });
    expect(button.closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
    fireEvent.click(button);
    const tip = screen.getByText('cooling.case3d.model.detail');
    expect(tip.closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
  });
});

describe('CoolingCase3D Build link', () => {
  it.each(['both', 'case', 'airflow'] as const)('opens Build from the canvas in %s mode', mode => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    const opened = vi.fn();
    const off = onOpenBuild(opened);
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} flowMode={mode} />);
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.build.customize' }));
    off();
    expect(opened).toHaveBeenCalledWith(encodeURIComponent('/builder'));
  });

  it('stays with the collision view on', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} flowMode="case" collisionShapes />);
    expect(screen.getByRole('button', { name: 'cooling.case3d.build.customize' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'cooling.case3d.model.label' })).toBeTruthy();
  });

  it('shows the Build button with its label beside the bottom controls', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(ui());
    const build = screen.getByRole('button', { name: 'cooling.case3d.build.customize' });
    expect(build.textContent).toContain('cooling.case3d.build.customize');
    expect(within(build).getByRole('img', { name: 'panel.widget.build.badge', hidden: true })).toBeTruthy();
    const controls = screen.getByRole('group', { name: 'cooling.case3d.flow.controls' });
    expect(build.parentElement?.parentElement?.contains(controls)).toBe(true);
    expect(controls.contains(build)).toBe(false);
  });

  it('captions the view as a simulation, with the detail behind an info button, beside the Build button', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(ui());
    const build = screen.getByRole('button', { name: 'cooling.case3d.build.customize' });
    const note = screen.getByText('cooling.case3d.model.note');
    expect(note.parentElement).toBe(build.parentElement);
    expect(note.contains(screen.getByRole('button', { name: 'cooling.case3d.model.label' }))).toBe(true);
  });
});

describe('CoolingCase3D simulated fans', () => {
  const mountReady = (bindings: CoolingLayout['bindings'] = []) => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    render(ui());
  };
  const open = (slot = 'front:120:0') => {
    act(() => h.pick.current?.(slot, 10, 10));
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.product.source' }));
  };
  const apply = (bindings: CoolingLayout['bindings']) => (h.layout.edit.mock.calls.at(-1)![0] as (l: CoolingLayout) => CoolingLayout)({ directions: {}, bindings, tests: [] }).bindings;

  it('lists one simulated fan entry under its group heading after the real devices, with no linked-elsewhere note', () => {
    mountReady([{ channelId: 'sim:1000', slotKeys: ['rear:120:0'] }]);
    open();
    const text = screen.getAllByRole('option').map(o => o.textContent ?? '');
    expect(text.filter(t => t.includes('cooling.case3d.sim.fan'))).toHaveLength(1);
    expect(text.findIndex(t => t.includes('Fan B'))).toBeLessThan(text.findIndex(t => t.includes('cooling.case3d.sim.fan')));
    expect(screen.getByText('cooling.case3d.sim.group')).toBeTruthy();
    expect(text.join('|')).not.toContain('cooling.case3d.linkedTo');
  });

  it('starts a slot at the default simulated speed and keeps the other simulated slots', () => {
    const start = [{ channelId: 'sim:1500', slotKeys: ['rear:120:0'] }, { channelId: 'none', slotKeys: ['front:120:0'] }];
    mountReady(start);
    open();
    fireEvent.click(screen.getAllByRole('option').find(o => o.textContent?.includes('cooling.case3d.sim.fan'))!);
    expect(apply(start)).toEqual([{ channelId: 'sim:1500', slotKeys: ['rear:120:0', 'front:120:0'] }]);
  });

  it('shows the speed slider only for a simulated slot, previews a drag live and saves once when it ends', async () => {
    const start = [{ channelId: 'sim:1500', slotKeys: ['front:120:0', 'rear:120:0'] }];
    mountReady(start);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(screen.getByRole('dialog').textContent).toContain('cooling.case3d.sim.fan');
    const before = lastState().flow.fanCfm['front:120:0'];
    const slider = screen.getByRole('slider', { name: 'cooling.case3d.sim.speed' });
    fireEvent.change(slider, { target: { value: '2100' } });
    // The stats and particles follow the drag; nothing is saved yet.
    expect(lastState().flow.fanCfm['front:120:0']).toBeGreaterThan(before);
    expect(h.layout.edit).not.toHaveBeenCalled();
    fireEvent.keyUp(slider);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(h.layout.edit).toHaveBeenCalledTimes(1);
    expect(apply(start)).toEqual([{ channelId: 'sim:1500', slotKeys: ['rear:120:0'] }, { channelId: 'sim:2100', slotKeys: ['front:120:0'] }]);
  });

  it('keeps two slots at different simulated speeds and marks both for the renderer', () => {
    mountReady([{ channelId: 'sim:700', slotKeys: ['front:120:0'] }, { channelId: 'sim:2400', slotKeys: ['rear:120:0'] }]);
    expect([...lastState().simulated].sort()).toEqual(['front:120:0', 'rear:120:0']);
    expect([...lastState().bound].sort()).toEqual(['front:120:0', 'rear:120:0']);
  });

  it('hides the slider for a real device and clears the simulated fan when one is chosen', () => {
    const start = [{ channelId: 'sim:1500', slotKeys: ['front:120:0', 'rear:120:0'] }];
    mountReady(start);
    open();
    fireEvent.click(screen.getByRole('option', { name: /Fan A/ }));
    expect(apply(start)).toEqual([{ channelId: 'sim:1500', slotKeys: ['rear:120:0'] }, { channelId: 'fan-a', slotKeys: ['front:120:0'] }]);
  });

  it('treats a stopped simulated fan at zero RPM as simulated, with an unlabeled slider', () => {
    mountReady([{ channelId: 'sim:0', slotKeys: ['front:120:0'] }]);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    const slider = screen.getByRole('slider', { name: 'cooling.case3d.sim.speed' }) as HTMLInputElement;
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('3000');
    expect(screen.queryByText('cooling.case3d.sim.speed')).toBeNull();
    expect(screen.getByRole('dialog').textContent).toContain('cooling.case3d.sim.fan');
  });

  it('shows no slider on a slot with a real device', () => {
    mountReady([{ channelId: 'fan-a', slotKeys: ['front:120:0'] }]);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(screen.queryByRole('slider', { name: 'cooling.case3d.sim.speed' })).toBeNull();
  });

  it('ships the simulated-fan strings in every locale', () => {
    const locales = import.meta.glob('../../../../locales/*.json', { eager: true, import: 'default' }) as Record<string, Record<string, string>>;
    const files = Object.entries(locales);
    expect(files.length).toBeGreaterThan(1);
    for (const [name, dict] of files) {
      for (const key of ['cooling.case3d.sim.fan', 'cooling.case3d.sim.group', 'cooling.case3d.sim.speed', 'cooling.case3d.position.gpu']) expect(dict[key], `${name} ${key}`).toBeTruthy();
      expect(dict['cooling.case3d.sim.rpm'], name).toContain('{value}');
    }
  });
});

describe('CoolingCase3D deselect', () => {
  const mountWith = (onClear = vi.fn(), onSelect = vi.fn()) => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={channels} selectedChannelId="fan-a" onSelectChannel={onSelect} onClearSelection={onClear} />);
    return { onClear, onSelect };
  };

  it('clears the selection and closes the popover on a click of empty space', () => {
    const { onClear } = mountWith();
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(screen.getByRole('dialog')).toBeTruthy();
    onClear.mockClear();
    act(() => h.pick.current?.(null, 40, 40));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the dialog open when a fan is clicked', () => {
    mountWith();
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('CoolingCase3D selection highlight', () => {
  const bindings = [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }, { channelId: 'fan-b', slotKeys: ['rear:120:0'] }];
  const mountSel = (ids: string[]) => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    const view = (next: string[]) => <CoolingCase3D channels={channels} selectedChannelId={next.length === 1 ? next[0] : null} selectedChannelIds={next} onSelectChannel={vi.fn()} />;
    const { rerender } = render(view(ids));
    return (next: string[]) => rerender(view(next));
  };
  const lit = () => [...lastState().highlighted].sort();

  it('highlights the slots of one selected device', () => {
    mountSel(['fan-a']);
    expect(lit()).toEqual(['front:120:0']);
  });

  it('highlights the slots of every selected device', () => {
    mountSel(['fan-a', 'fan-b']);
    expect(lit()).toEqual(['front:120:0', 'rear:120:0']);
  });

  it('dims every fan when the selected device is bound to no slot', () => {
    mountSel(['fan-c']);
    expect(lit()).toEqual([]);
    expect(lastState().filtering).toBe(true);
  });

  it('does not filter when nothing is selected', () => {
    mountSel([]);
    expect(lastState().filtering).toBe(false);
  });

  it('clears the highlight on deselect, without re-solving the airflow', () => {
    const reselect = mountSel(['fan-a', 'fan-b']);
    const flow = lastState().flow;
    reselect([]);
    expect(lit()).toEqual([]);
    expect(lastState().flow).toBe(flow);
  });
});

describe('CoolingCase3D replacing a fan selection', () => {
  const bindings = [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }, { channelId: 'fan-b', slotKeys: ['rear:120:0'] }];
  const mount = (selectedIds: string[], onSelect = vi.fn(), onClear = vi.fn()) => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    render(<CoolingCase3D channels={channels} selectedChannelId={selectedIds.length === 1 ? selectedIds[0] : null} selectedChannelIds={selectedIds} onSelectChannel={onSelect} onClearSelection={onClear} />);
    return { onSelect, onClear };
  };

  it('moves the list selection to the newly clicked fan even while another device is selected', () => {
    const { onSelect } = mount(['fan-a']);
    act(() => h.pick.current?.('rear:120:0', 10, 10));
    expect(onSelect).toHaveBeenCalledWith('fan-b');
  });

  it('does not reselect the device that is already the only selection', () => {
    const { onSelect } = mount(['fan-a']);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('drops the previous list selection when the clicked fan has no device', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings: [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }], tests: [] } });
    const onClear = vi.fn();
    render(<CoolingCase3D channels={channels} selectedChannelId="fan-a" selectedChannelIds={['fan-a']} onSelectChannel={vi.fn()} onClearSelection={onClear} />);
    act(() => h.pick.current?.('rear:120:0', 10, 10, { toggle: false, add: false }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('selects the remaining fan, not the removed one, when a Ctrl toggle leaves one fan', () => {
    const { onSelect } = mount([]);
    act(() => h.pick.current?.('front:120:0', 10, 10, { toggle: false, add: true }));
    act(() => h.pick.current?.('rear:120:0', 10, 10, { toggle: false, add: true }));
    onSelect.mockClear();
    act(() => h.pick.current?.('front:120:0', 10, 10, { toggle: true, add: false }));
    expect(onSelect).toHaveBeenLastCalledWith('fan-b');
  });

  it('leaves the list selection alone on a Ctrl toggle', () => {
    const { onSelect, onClear } = mount(['fan-a']);
    act(() => h.pick.current?.('rear:120:0', 10, 10, { toggle: true, add: false }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClear).not.toHaveBeenCalled();
  });
});

describe('CoolingCase3D idle re-solves', () => {
  const chans = (rpm: [number, number, number]) => [
    { id: 'fan-a', name: 'Fan A', rpm: rpm[0], dutyPercent: 30, maxRpm: 1500 },
    { id: 'fan-b', name: 'Fan B', rpm: rpm[1], dutyPercent: 30, maxRpm: 1500 },
    { id: 'fan-c', name: 'Fan C', rpm: rpm[2], dutyPercent: 30, maxRpm: 1500 },
  ] as FanChannel[];
  const bindings = [{ channelId: 'fan-a', slotKeys: ['front:120:0'] }, { channelId: 'fan-b', slotKeys: ['rear:120:0'] }];
  const flows = () => new Set(h.renderers[h.renderers.length - 1].setState.mock.calls.map(c => c[0].flow)).size;

  it('sends the scene once, then no new flow input for repeated topic pings with new identities and steady rpm', () => {
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    h.setup = { record: record(1), loaded: true };
    const { rerender } = render(<CoolingCase3D channels={chans([950, 520, 0])} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const first = flows();
    for (let ping = 2; ping < 40; ping++) {
      h.setup = { record: record(ping), loaded: true };
      setLayout({ layout: { directions: {}, bindings: bindings.map(b => ({ ...b, slotKeys: [...b.slotKeys] })), tests: [] } });
      rerender(<CoolingCase3D channels={chans([950 + (ping % 4) * 8, 520 - (ping % 3) * 5, 0])} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    }
    expect(flows()).toBe(first);
  });

  it('absorbs a fan curve easing the rpm by a tenth, and solves again for a real ramp', () => {
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    h.setup = { record: record(1), loaded: true };
    const { rerender } = render(<CoolingCase3D channels={chans([950, 520, 0])} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const first = flows();
    rerender(<CoolingCase3D channels={chans([1040, 570, 0])} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    expect(flows()).toBe(first);
    rerender(<CoolingCase3D channels={chans([1400, 900, 0])} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    expect(flows()).toBe(first + 1);
  });

  it('hands the scene a flow input on the render where the fans first appear, with no stale one before it', () => {
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    h.setup = { record: record(1), loaded: true };
    render(<CoolingCase3D channels={chans([950, 520, 0])} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const calls = h.renderers[h.renderers.length - 1].setState.mock.calls.map(c => c[0].flow);
    const withFlow = calls.filter(f => f !== null);
    expect(withFlow.length).toBeGreaterThan(0);
    expect(new Set(withFlow).size).toBe(1);
  });
});

describe('CoolingCase3D collision shapes', () => {
  const mountMode = (props: Partial<React.ComponentProps<typeof CoolingCase3D>> = {}) => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} {...props} />);
  };
  const pickMode = (name: string) => fireEvent.click(within(screen.getByRole('radiogroup', { name: 'cooling.case3d.flow.mode.label' })).getByText(name));

  it('draws the collision shapes when switched on, in case and airflow and in case alone, and reports it to be remembered', () => {
    const onChange = vi.fn();
    mountMode({ onCollisionShapesChange: onChange });
    expect(lastState().flowOptions.collisions).toBe(false);
    fireEvent.click(screen.getByRole('switch', { name: 'cooling.case3d.flow.collisions' }));
    expect(lastState().flowOptions.collisions).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith(true);
    pickMode('cooling.case3d.flow.mode.case');
    expect(lastState().flowOptions.collisions).toBe(true);
  });

  it('hides the switch and draws nothing but particles in airflow mode', () => {
    mountMode({ collisionShapes: true });
    expect(lastState().flowOptions.collisions).toBe(true);
    pickMode('cooling.case3d.flow.mode.airflow');
    expect(screen.queryByRole('switch', { name: 'cooling.case3d.flow.collisions' })).toBeNull();
    expect(lastState().flowOptions.collisions).toBe(false);
    expect(lastState().showCase).toBe(false);
  });

  it('hides the switch and never draws collision shapes without dev tools, even when remembered on', () => {
    h.devTools = false;
    mountMode({ collisionShapes: true });
    expect(screen.queryByRole('switch', { name: 'cooling.case3d.flow.collisions' })).toBeNull();
    expect(lastState().flowOptions.collisions).toBe(false);
  });
});

describe('CoolingCase3D GPU fan slots', () => {
  it('draws a gpu slot, lets it be picked, and names it GPU', () => {
    const layout = caseLayout();
    layout.fanSlots.push({ key: 'gpu:fan:0', position: 'gpu', size: 90, index: 0, taken: 'fan', box: { min: [150, 20, 10], size: [90, 10, 90] }, axis: [0, 1, 0] } as never);
    h.setup = { record: { rev: 1, setup: { version: 1, case: {}, items: [], resolved: { objects: [], caseLayout: layout } } }, loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings: [{ channelId: 'none', slotKeys: ['gpu:fan:0'] }], tests: [] } });
    render(ui());
    expect(lastState().layout.fanSlots.map((s: { key: string }) => s.key)).toContain('gpu:fan:0');
    expect(lastState().directions['gpu:fan:0']).toBeDefined();
    act(() => h.pick.current?.('gpu:fan:0', 10, 10));
    expect(screen.getByRole('dialog').textContent).toContain('cooling.case3d.position.gpu');
  });

  it('binds the card fans to the GPU fan channel with no stored binding and runs them at its live speed', () => {
    const layout = caseLayout();
    layout.fanSlots = [0, 1, 2].map(i => ({ key: `gpu:fan:${i}`, position: 'gpu', size: 90, index: i, taken: 'fan', box: { min: [150 + i * 95, 20, 10], size: [90, 10, 90] }, axis: [0, 1, 0] })) as never;
    const gpu = [{ id: 'gpu-1', name: 'GPU Fan 1', rpm: 1858, dutyPercent: 40, isGpu: true }, { id: 'gpu-2', name: 'GPU Fan 2', rpm: 1858, dutyPercent: 40, isGpu: true }] as FanChannel[];
    h.setup = { record: { rev: 1, setup: { version: 1, case: {}, items: [], resolved: { objects: [], caseLayout: layout } } }, loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={gpu} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    const state = lastState();
    expect([...state.bound].sort()).toEqual(['gpu:fan:0', 'gpu:fan:1', 'gpu:fan:2']);
    expect(state.simulated.size).toBe(0);
    expect(screen.queryByText('cooling.case3d.noFans')).toBeNull();
    for (const k of ['gpu:fan:0', 'gpu:fan:1', 'gpu:fan:2']) expect(state.flow.fanCfm[k]).toBeGreaterThan(0);
    act(() => h.pick.current?.('gpu:fan:2', 10, 10));
    expect(screen.getByRole('dialog').textContent).toContain('GPU Fan 2');
    expect(h.layout.edit).not.toHaveBeenCalled();
  });

  it('reads stopped GPU fans as idle', () => {
    const layout = caseLayout();
    layout.fanSlots = [{ key: 'gpu:fan:0', position: 'gpu', size: 90, index: 0, taken: 'fan', box: { min: [150, 20, 10], size: [90, 10, 90] }, axis: [0, 1, 0] }] as never;
    const gpu = [{ id: 'gpu-1', name: 'GPU Fan 1', rpm: 0, dutyPercent: 0, isGpu: true }] as FanChannel[];
    h.setup = { record: { rev: 1, setup: { version: 1, case: {}, items: [], resolved: { objects: [], caseLayout: layout } } }, loaded: true };
    setLayout({ settled: true });
    render(<CoolingCase3D channels={gpu} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    expect(lastState().flow.fanCfm['gpu:fan:0']).toBe(0);
  });
});

describe('CoolingCase3D while Build resolves the layout out of sight', () => {
  const withResolve = (phase: 'idle' | 'resolving' | 'failed', retry = vi.fn()) => (
    <CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} autoResolve={{ phase, retry }} />
  );
  const emptyRecord = { rev: 0, setup: { version: 1, case: {}, items: [], resolved: { objects: [] } } };

  beforeEach(() => {
    setLayout({ settled: true });
  });

  it('says the view is being prepared, with no spinner left once it is drawn', () => {
    h.setup = { record: emptyRecord, loaded: true };
    const { rerender } = render(withResolve('resolving'));
    expect(screen.getByText('cooling.case3d.resolving.title')).toBeTruthy();
    expect(screen.queryByText('cooling.case3d.unsupported.title')).toBeNull();
    expect(createCaseRenderer).not.toHaveBeenCalled();
    h.setup = { record: record(1), loaded: true };
    rerender(withResolve('resolving'));
    expect(screen.queryByText('cooling.case3d.resolving.title')).toBeNull();
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
  });

  it('keeps the notice of a case the view does not draw, once the resolve is over', () => {
    h.setup = { record: record(1, false, 'HYTE Y60'), loaded: true };
    render(withResolve('idle'));
    expect(screen.getByText('cooling.case3d.unsupported.title')).toBeTruthy();
  });

  it('says it could not prepare the view, and retries or opens Build on request', () => {
    h.setup = { record: emptyRecord, loaded: true };
    const retry = vi.fn();
    const opened = vi.fn();
    const off = onOpenBuild(opened);
    render(withResolve('failed', retry));
    expect(screen.getByText('cooling.case3d.resolveFailed.title')).toBeTruthy();
    expect(screen.getByText('cooling.case3d.resolveFailed.hint')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.resolveFailed.retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.empty.action' }));
    expect(opened).toHaveBeenCalledTimes(1);
    off();
  });

  it('draws an older layout while a failed resolve is behind it', () => {
    h.setup = { record: record(1), loaded: true };
    render(withResolve('failed'));
    expect(screen.queryByText('cooling.case3d.resolveFailed.title')).toBeNull();
    expect(createCaseRenderer).toHaveBeenCalledTimes(1);
  });
});

describe('CoolingCase3D renderer creation', () => {
  const contextBlocked = () => new Error('A WebGL context could not be created. Reason: Web page caused context loss and was blocked');
  const mountSettled = () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    return render(ui());
  };

  it('retries once after a refused context and then runs the view', () => {
    vi.useFakeTimers();
    try {
      vi.mocked(createCaseRenderer).mockImplementationOnce(() => { throw contextBlocked(); });
      mountSettled();
      expect(vi.mocked(createCaseRenderer)).toHaveBeenCalledTimes(1);
      act(() => { vi.advanceTimersByTime(1000); });
      expect(vi.mocked(createCaseRenderer)).toHaveBeenCalledTimes(2);
      expect(h.renderers).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('throws to the boundary when the retry is refused too', () => {
    vi.useFakeTimers();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.mocked(createCaseRenderer).mockImplementation(() => { throw contextBlocked(); });
      mountSettled();
      expect(() => act(() => { vi.advanceTimersByTime(1000); })).toThrow('context loss');
      expect(vi.mocked(createCaseRenderer)).toHaveBeenCalledTimes(2);
    } finally {
      vi.mocked(createCaseRenderer).mockReset();
      quiet.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('CoolingCase3D dev-tools flow controls', () => {
  const names = ['cooling.case3d.flow.heat', 'cooling.case3d.flow.labels', 'cooling.case3d.flow.collisions', 'cooling.case3d.flow.grid'];
  const devOnly = names.slice(2);
  const mount = () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    return render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} />);
  };

  it('renders heat volume, collision shapes and show grid with dev tools on', () => {
    mount();
    for (const name of names) expect(screen.getByRole('switch', { name })).toBeTruthy();
  });

  it('hides collision shapes and show grid but keeps heat volume with dev tools off', () => {
    h.devTools = false;
    mount();
    for (const name of devOnly) expect(screen.queryByRole('switch', { name })).toBeNull();
    expect(screen.getByRole('switch', { name: names[0] })).toBeTruthy();
    expect(screen.getByRole('switch', { name: names[1] })).toBeTruthy();
  });

  it('lays the toggles out as pills after the legend: heat volume, then labels, then the dev toggles, none in the bottom bar', () => {
    mount();
    const legend = screen.getByRole('group', { name: /cooling.case3d.flow.legend/ });
    const row = legend.parentElement!;
    const order = [...row.querySelectorAll('[role="switch"]')].map(el => el.getAttribute('aria-label'));
    expect(order[0]).toBe(names[0]);
    expect(order[1]).toBe(names[1]);
    expect([...order].sort()).toEqual([...names].sort());
    const bar = screen.getByRole('group', { name: 'cooling.case3d.flow.controls' });
    expect(bar.querySelector('[role="switch"]')).toBeNull();
  });

  it('turns the grid view on only with dev tools on', () => {
    mount();
    expect(lastState().flowOptions.grid).toBe(false);
    fireEvent.click(screen.getByRole('switch', { name: 'cooling.case3d.flow.grid' }));
    expect(lastState().flowOptions.grid).toBe(true);
    h.devTools = false;
    const pick = (name: string) => fireEvent.click(within(screen.getByRole('radiogroup', { name: 'cooling.case3d.flow.mode.label' })).getByText(name));
    pick('cooling.case3d.flow.mode.case');
    expect(lastState().flowOptions.grid).toBe(false);
  });
});

describe('CoolingCase3D settling notice', () => {
  const NOTICE = 'cooling.case3d.flow.settling';
  const emit = (settling: boolean) => act(() => { h.renderers[0].setSettlingListener.mock.calls.at(-1)![0](settling); });
  const mounted = () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    render(ui());
  };

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); h.settlingOnAttach = false; });

  it('stays hidden until the solve has run for 1.5 s', () => {
    mounted();
    emit(true);
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_DELAY_MS - 1); });
    expect(screen.queryByText(NOTICE)).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByText(NOTICE)).toBeTruthy();
  });

  it('never flashes for a solve that settles first', () => {
    mounted();
    emit(true);
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_DELAY_MS - 1); });
    emit(false);
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_DELAY_MS * 2); });
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('hides as soon as the solve is steady', () => {
    mounted();
    emit(true);
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_DELAY_MS + SETTLING_NOTICE_MIN_SHOWN_MS); });
    expect(screen.getByText(NOTICE)).toBeTruthy();
    emit(false);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('keeps the notice for a minimum time when the solve settles just after it shows', () => {
    mounted();
    emit(true);
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_DELAY_MS); });
    emit(false);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_MIN_SHOWN_MS - 1); });
    expect(screen.getByText(NOTICE)).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('hides at once when the notice has already been shown past the minimum', () => {
    mounted();
    emit(true);
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_DELAY_MS + SETTLING_NOTICE_MIN_SHOWN_MS); });
    emit(false);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('shows the notice for a solve already settling when the listener attaches', () => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true });
    h.settlingOnAttach = true;
    render(ui());
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_DELAY_MS); });
    expect(screen.getByText(NOTICE)).toBeTruthy();
  });

  it('waits the delay again on a re-solve', () => {
    mounted();
    emit(true);
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_DELAY_MS + SETTLING_NOTICE_MIN_SHOWN_MS); });
    emit(false);
    emit(true);
    expect(screen.queryByText(NOTICE)).toBeNull();
    act(() => { vi.advanceTimersByTime(SETTLING_NOTICE_DELAY_MS); });
    expect(screen.getByText(NOTICE)).toBeTruthy();
  });
});

describe('CoolingCase3D fan product', () => {
  const FRONT = 'front:120:0';
  const REAR = 'rear:120:0';
  const product = { title: 'Maker Fan 120 Pro Edition With A Very Long Catalog Title', rpmMax: 1500, airflowCfm: 60, staticPressureMmH2O: 1.8 };
  const ownedFan = { id: 'f', kind: 'fan', owned: true, catalog: { category: 'fan', partId: 'p', title: 'Owned fan', specs: { sizeMm: 120, airflowCfm: 99, staticPressureMmH2O: 3 } } };
  const productRecord = (fan: Record<string, unknown> | undefined = product) => {
    const r = record();
    r.setup.items = [ownedFan] as never;
    r.setup.resolved.caseLayout.fanSlots = r.setup.resolved.caseLayout.fanSlots.map(sl => (sl.key === FRONT && fan ? { ...sl, fan } : sl)) as never;
    return r;
  };
  const mountWith = (bindings: CoolingLayout['bindings'] = [], fan?: Record<string, unknown>) => {
    h.setup = { record: productRecord(fan), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    render(ui());
  };
  const pick = (key: string) => act(() => h.pick.current?.(key, 10, 10));
  const value = (id: string) => screen.getByTestId(id).getAttribute('data-value');

  it('shows the name, the rated figures and the current airflow of a slot with its own product', () => {
    mountWith([{ channelId: 'fan-a', slotKeys: [FRONT] }]);
    pick(FRONT);
    expect(screen.getByTestId('fan-product-name').textContent).toBe(product.title);
    expect(value('fan-product-rpm')).toBe('1500');
    expect(value('fan-product-cfm')).toBe('60');
    expect(value('fan-product-pressure')).toBe('1.8');
    expect(screen.getByText('cooling.case3d.product.source')).toBeTruthy();
    expect(screen.queryByTestId('fan-product-source')).toBeNull();
    expect(screen.getByRole('group', { name: 'cooling.case3d.product.currentCfm' }).contains(screen.getByTestId('fan-product-current'))).toBe(true);
  });

  it('shows the current airflow the solver is given for that fan', () => {
    mountWith([{ channelId: 'fan-a', slotKeys: [FRONT] }]);
    pick(FRONT);
    const given = lastState().flow.fanCfm[FRONT] as number;
    expect(given).toBeGreaterThan(0);
    expect(Number(value('fan-product-current'))).toBe(Math.round(given));
  });

  it('keeps showing the solver value while a small tach drift is held back from the solver', () => {
    h.setup = { record: productRecord(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings: [{ channelId: 'fan-a', slotKeys: [FRONT] }], tests: [] } });
    const withRpm = (rpm: number) => <CoolingCase3D channels={channels.map(c => (c.id === 'fan-a' ? { ...c, rpm } : c))} selectedChannelId={null} onSelectChannel={vi.fn()} />;
    const { rerender } = render(withRpm(1500));
    pick(FRONT);
    const given = lastState().flow.fanCfm[FRONT] as number;
    rerender(withRpm(1400));
    expect(lastState().flow.fanCfm[FRONT]).toBe(given);
    expect(Number(value('fan-product-current'))).toBe(Math.round(given));
  });

  it('omits a rating the catalog does not state', () => {
    mountWith([{ channelId: 'fan-a', slotKeys: [FRONT] }], { title: 'Maker Fan', airflowCfm: 60 });
    pick(FRONT);
    expect(screen.queryByTestId('fan-product-rpm')).toBeNull();
    expect(screen.queryByTestId('fan-product-pressure')).toBeNull();
    expect(screen.getByTestId('fan-product-cfm')).toBeTruthy();
  });

  it('names the simulated speed of an unlinked fan, at the unassigned default', () => {
    mountWith();
    pick(FRONT);
    expect(screen.queryByText('cooling.case3d.product.simulatedAt')).toBeNull();
    expect((screen.getByRole('slider', { name: 'cooling.case3d.sim.speed' }) as HTMLInputElement).value).toBe('500');
    expect(Number(value('fan-product-current'))).toBeGreaterThan(0);
  });

  it('reads 0 current airflow for a fan linked to none', () => {
    mountWith([{ channelId: 'none', slotKeys: [FRONT] }]);
    pick(FRONT);
    expect(value('fan-product-current')).toBe('0');
  });

  it('shows no product block for a slot with no product, even with an owned same-size fan in the setup', () => {
    mountWith();
    pick(REAR);
    expect(screen.queryByTestId('fan-product')).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('puts a current-airflow pill on a fan with a product only', () => {
    mountWith([{ channelId: 'fan-a', slotKeys: [FRONT] }]);
    expect(screen.getByTestId(`fan-cfm-${FRONT}`)).toBeTruthy();
    expect(screen.queryByTestId(`fan-cfm-${REAR}`)).toBeNull();
    const calls = h.renderers[0].setAnchors.mock.calls.filter(c => c[2] === 'fan-cfm' && c[0].length > 0);
    expect(calls.at(-1)![0].map((a: { key: string }) => a.key)).toEqual([FRONT]);
  });

  it('hides the airflow pills and stops following the fans when Labels is switched off, and brings them back on', () => {
    mountWith([{ channelId: 'fan-a', slotKeys: [FRONT] }]);
    const labels = screen.getByRole('switch', { name: 'cooling.case3d.flow.labels' });
    expect(labels.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(labels);
    expect(screen.queryByTestId(`fan-cfm-${FRONT}`)).toBeNull();
    expect(screen.queryByTestId('temp-label-cpu')).toBeNull();
    expect(screen.queryByTestId('temp-label-gpu')).toBeNull();
    const calls = h.renderers[0].setAnchors.mock.calls.filter(c => c[2] === 'fan-cfm');
    expect(calls.at(-1)![0]).toEqual([]);
    fireEvent.click(labels);
    expect(screen.getByTestId(`fan-cfm-${FRONT}`)).toBeTruthy();
  });

  it('reads 0 on the pill of a fan that is not turning', () => {
    mountWith([{ channelId: 'none', slotKeys: [FRONT] }]);
    expect(screen.getByTestId(`fan-cfm-${FRONT}`).getAttribute('data-cfm')).toBe('0');
  });

  it('puts no pill on a fan that has ratings but no product name', () => {
    mountWith([], { airflowCfm: 60 });
    expect(screen.queryByTestId(`fan-cfm-${FRONT}`)).toBeNull();
  });

  it('keeps the multi-select controls free of product detail', () => {
    mountWith([{ channelId: 'fan-a', slotKeys: [FRONT] }]);
    pick(FRONT);
    act(() => h.pick.current?.(REAR, 10, 10, { toggle: true, add: false }));
    expect(screen.getByRole('dialog').textContent).toContain('cooling.case3d.multi.title');
    expect(screen.queryByTestId('fan-product')).toBeNull();
  });
});

describe('CoolingCase3D PSU fan source', () => {
  const psuKey = 'psu:fan:0';
  const mountPsu = (bindings: CoolingLayout['bindings'] = []) => {
    const layout = caseLayout();
    layout.fanSlots.push({ key: psuKey, position: 'psu', size: 140, index: 0, taken: 'fan', box: { min: [300, 10, 10], size: [10, 140, 140] }, axis: [-1, 0, 0] } as never);
    h.setup = { record: { rev: 1, setup: { version: 1, case: {}, items: [], resolved: { objects: [], caseLayout: layout } } }, loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    const all = [...channels, { id: 'corsair-psu:1', name: 'Corsair HX1500i', rpm: 600, dutyPercent: 30, maxRpm: 2000, kind: 'Fan' }, { id: 'ro-fan', name: 'Read-only fan', rpm: 900, dutyPercent: 0, controlled: false, readOnly: true }] as FanChannel[];
    render(<CoolingCase3D channels={all} selectedChannelId={null} onSelectChannel={vi.fn()} />);
    act(() => h.pick.current?.(psuKey, 10, 10));
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.product.source' }));
  };

  it('offers every fan channel, read-only ones included, plus the simulated fan', () => {
    mountPsu();
    const text = screen.getAllByRole('option').map(o => o.textContent ?? '');
    for (const name of ['Fan A', 'Fan B', 'Corsair HX1500i', 'Read-only fan', 'cooling.case3d.sim.fan']) expect(text.some(t => t.includes(name))).toBe(true);
  });

  it('links the PSU fan channel to the PSU slot', () => {
    mountPsu();
    fireEvent.click(screen.getAllByRole('option').find(o => o.textContent?.includes('Corsair HX1500i'))!);
    const edited = (h.layout.edit.mock.calls.at(-1)![0] as (l: CoolingLayout) => CoolingLayout)({ directions: {}, bindings: [], tests: [] });
    expect(edited.bindings).toEqual([{ channelId: 'corsair-psu:1', slotKeys: [psuKey] }]);
  });
});

describe('CoolingCase3D history hook', () => {
  const mountRecorded = (onBeforeEdit: () => void, bindings: CoolingLayout['bindings'] = []) => {
    h.setup = { record: record(), loaded: true };
    setLayout({ settled: true, layout: { directions: {}, bindings, tests: [] } });
    render(<CoolingCase3D channels={channels} selectedChannelId={null} onSelectChannel={vi.fn()} onBeforeEdit={onBeforeEdit} />);
  };

  it('calls once before a direction edit, and not when the direction is already that', () => {
    const before = vi.fn();
    mountRecorded(before);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    fireEvent.click(screen.getByRole('radio', { name: 'cooling.case3d.direction.exhaust' }));
    expect(before).toHaveBeenCalledTimes(1);
    expect(before).toHaveBeenCalledWith('layout', ['front:120:0']);
    expect(h.layout.edit).toHaveBeenCalledTimes(1);
    const intake = screen.getByRole('radio', { name: 'cooling.case3d.direction.intake' });
    expect(intake.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(intake);
    // The edit still lands (it stores an explicit override); only the history entry is skipped.
    expect(h.layout.edit).toHaveBeenCalledTimes(2);
    expect(before).toHaveBeenCalledTimes(1);
  });

  it('calls once before linking a device to several fans', () => {
    const before = vi.fn();
    mountRecorded(before);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    act(() => h.pick.current?.('rear:120:0', 10, 10, { toggle: true, add: false }));
    fireEvent.click(screen.getByRole('button', { name: 'cooling.case3d.device.label' }));
    fireEvent.click(screen.getByRole('option', { name: /Fan A/ }));
    expect(before).toHaveBeenCalledTimes(1);
    expect(before.mock.calls[0][1]).toEqual(['front:120:0', 'rear:120:0']);
    expect(h.layout.edit).toHaveBeenCalledTimes(1);
  });

  it('calls once for a whole simulated speed drag, at its release', async () => {
    const before = vi.fn();
    mountRecorded(before, [{ channelId: 'sim:1500', slotKeys: ['front:120:0', 'rear:120:0'] }]);
    act(() => h.pick.current?.('front:120:0', 10, 10));
    const slider = screen.getByRole('slider', { name: 'cooling.case3d.sim.speed' });
    fireEvent.change(slider, { target: { value: '1800' } });
    fireEvent.change(slider, { target: { value: '2100' } });
    expect(before).not.toHaveBeenCalled();
    fireEvent.keyUp(slider);
    await waitFor(() => expect(before).toHaveBeenCalledTimes(1));
    expect(before).toHaveBeenCalledWith('layout', ['front:120:0']);
  });
});
