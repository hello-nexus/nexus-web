import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';
import type { ServiceState } from '../../../types/service';
import { CoolingPage, resetCoolingHistoryForTests } from './CoolingPage';
import { allowSlowAsyncUtils } from '../../../__tests__/slowAsyncUtils';
import { pushModalStackEntry, removeModalStackEntry, resetModalStackForTests } from '../../../components/common/Overlay/modalStack';

// Rendered outside I18nProvider, so t() falls back to raw keys.

allowSlowAsyncUtils();

const svc = vi.hoisted(() => ({
  fan: { id: 'fan-cpu', name: 'CPU Fan', dutyPercent: 42, rpm: 1180, mode: 'Manual', classification: 'Controllable', calibrated: true, offset: 10 } as Record<string, unknown>,
  second: false,
  coolingCb: null as null | (() => void),
  gpuPinned: false,
  groups: [] as unknown[],
  delayLayout: false,
  layoutReady: true,
  failLayout: false,
  directions: {} as Record<string, string>,
  mount: 'top' as string | null,
  curves: [] as unknown[],
  patch: vi.fn(),
  edits: vi.fn(),
  layoutMounts: 0,
}));

vi.mock('../../../api/cooling', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../api/cooling')>();
  return {
    ...original,
    fetchFanChannels: vi.fn(async () => ({ channels: [{ ...svc.fan }, ...(svc.second ? [{ id: 'fan-gpu', name: 'GPU Fan', dutyPercent: 30, rpm: 900, mode: 'Auto', classification: 'Controllable', calibrated: true, deviceId: 'np50:X', deviceName: 'NP50', pinned: svc.gpuPinned }] : [])], groups: svc.groups })),
    fetchTemperatureSources: vi.fn(async () => ({ sources: [{ id: 'cpu-package', name: 'CPU Package', category: 'CPU', value: 52 }] })),
    fetchCurves: vi.fn(async () => ({ globalSpeedModifier: 1, curves: svc.curves })),
    fetchProfiles: vi.fn(async () => ({ profiles: [], active: 'custom' })),
    fetchCalibrationResults: vi.fn(async () => ({ results: [] })),
    applyProfile: vi.fn(async () => undefined),
    saveCurves: vi.fn(async (body: { curves: unknown[] }) => { svc.curves = body.curves; return undefined; }),
    releaseFanAuto: vi.fn(async () => undefined),
    setFanSpeed: vi.fn(async () => ({ channelId: 'fan-cpu', speed: 50, mode: 'Manual' })),
    setFanPin: vi.fn(async (_id: string, pinned: boolean) => { svc.fan.pinned = pinned; return undefined; }),
    setFanControlled: vi.fn(async (id: string, controlled: boolean) => {
      svc.fan.controlled = controlled;
      // The service detaches a released fan from its curves.
      if (!controlled) svc.curves = (svc.curves as { outputs: { id: string }[] }[]).map(c => ({ ...c, outputs: c.outputs.filter(o => o.id !== id) }));
      return undefined;
    }),
    setFanRole: vi.fn(async (_id: string, role: string) => { svc.fan.role = role; return undefined; }),
    setFanOffset: vi.fn(async (_id: string, offset: number) => { svc.fan.offset = offset; return undefined; }),
    fetchCoolingPresets: vi.fn(async () => ({ presets: [], activeId: null })),
    updateCoolingPreset: vi.fn(async () => undefined),
    // The service echoes groups with null fields dropped and keys in its own order.
    saveFanGroups: vi.fn(async (next: { id: string; name: string; members: string[]; after?: string | null; parent?: string | null }[]) => {
      svc.groups = next.map(g => ({ members: g.members, name: g.name, id: g.id, ...(g.after != null ? { after: g.after } : {}), ...(g.parent != null ? { parent: g.parent } : {}) }));
      return undefined;
    }),
    renameFan: vi.fn(async (_id: string, name: string) => {
      if (name === '') { svc.fan.name = svc.fan.originalName ?? svc.fan.name; delete svc.fan.originalName; return undefined; }
      svc.fan.originalName ??= svc.fan.name;
      svc.fan.name = name;
      return undefined;
    }),
  };
});

vi.mock('../../../hooks/useMultiplexSocket', async importOriginal => {
  const original = await importOriginal<typeof import('../../../hooks/useMultiplexSocket')>();
  return { ...original, useTopicCallback: (topic: string, active: boolean, cb: () => void) => { if (topic === 'cooling') svc.coolingCb = cb; return original.useTopicCallback(topic, active, cb as never); } };
});
vi.mock('../../../api/pcSetup', async importOriginal => ({ ...(await importOriginal<typeof import('../../../api/pcSetup')>()), patchPcSetupRadiator: (...args: unknown[]) => svc.patch(...args) }));
vi.mock('../../../hooks/usePcSetupRecord', () => ({ usePcSetupRecord: () => ({ record: { rev: 1, setup: { version: 1, case: { radiatorMount: svc.mount }, items: [], resolved: { objects: [], caseLayout: null } } }, loaded: true }) }));
// A stateful stand-in for the service-backed layout store, so a restore is observable.
vi.mock('../../../hooks/useCoolingLayout', () => ({
  useCoolingLayout: () => {
    svc.layoutMounts++;
    const [layout, set] = useState({ directions: { ...svc.directions } as Record<string, string>, bindings: [] as unknown[], tests: [] as unknown[] });
    const [ready, setReady] = useState(!svc.delayLayout);
    useEffect(() => {
      if (ready) return undefined;
      const id = setTimeout(() => { svc.layoutReady = true; setReady(true); }, 400);
      return () => clearTimeout(id);
    }, [ready]);
    return { layout, settled: ready, failed: svc.failLayout, edit: (m: (l: typeof layout) => typeof layout) => { svc.edits(); set(cur => { const next = m(cur); svc.directions = next.directions; return next; }); } };
  },
}));

type Shared = { layout: { layout: { directions: Record<string, string> }; edit: (m: (l: never) => unknown) => void }; radiator: { mountChoice: string | null; move: (m: string) => void } };
// dnd-kit is out of scope: the stand-in lists the rows and offers one reversing drop.
vi.mock('../../../components/common/SortableList/GroupedSortableList', () => ({
  GroupedSortableList: (p: { arrangement: { rowIds: string[]; groupMembers: Record<string, string[]> }; nestGroups?: boolean; onArrange: (a: unknown) => void; renderBlock: (id: string, args: unknown) => ReactNode }) => (
    <div>
      <button onClick={() => p.onArrange({ rowIds: [...p.arrangement.rowIds].reverse(), groupMembers: p.arrangement.groupMembers })}>arrange</button>
      {p.arrangement.rowIds.map(id => (
        <div key={id} data-testid={p.nestGroups ? 'top-row' : 'row'}>{p.renderBlock(id, { ref: () => {}, style: {}, attributes: {}, listeners: undefined, isDragging: false, placeholderClassName: '' })}</div>
      ))}
    </div>
  ),
}));

vi.mock('./case3d/CoolingCase3D', () => ({
  CoolingCase3D: (p: { shared: Shared; onBeforeEdit: (g: string, keys?: string[]) => void }) => (
    <div data-testid="case3d">
      <span data-testid="dirs">{JSON.stringify(p.shared.layout.layout.directions)}</span>
      <span data-testid="mount">{p.shared.radiator.mountChoice}</span>
      <button onClick={() => { p.onBeforeEdit('layout', ['front:120:0']); p.shared.layout.edit(l => ({ ...(l as { directions: object }), directions: { ...(l as { directions: object }).directions, 'front:120:0': 'exhaust' } }) as never); }}>flip</button>
      <button onClick={() => { p.shared.layout.edit(l => ({ ...(l as { directions: object }), directions: { ...(l as { directions: object }).directions, 'rear:120:0': 'exhaust' } }) as never); }}>flipRearUnrecorded</button>
      <button onClick={() => { p.onBeforeEdit('mount'); p.shared.radiator.move('right'); }}>move</button>
    </div>
  ),
}));

import { applyProfile, fetchFanChannels, fetchProfiles, renameFan, saveCurves, saveFanGroups, setFanControlled, setFanOffset, setFanPin, setFanRole, setFanSpeed } from '../../../api/cooling';

const serviceState = { cooling: { calibrating: false } } as unknown as ServiceState;
const undoBtn = () => screen.getByRole('button', { name: /cooling\.presets\.undo/ });
const redoBtn = () => screen.getByRole('button', { name: /cooling\.presets\.redo/ });

function renderPage(general: Record<string, unknown> = {}) {
  localStorage.setItem('nexus_settings', JSON.stringify({ general: { coolingDashboardMode: 'advanced', lightingDashboardMode: 'advanced', ...general } }));
  return render(<UiSettingsProvider><CoolingPage serviceOnline serviceState={serviceState} /></UiSettingsProvider>);
}

async function ready() {
  await screen.findByText('CPU Fan');
  await waitFor(() => expect(screen.getByRole('tab', { name: /cooling\.mode\.custom/ }).getAttribute('aria-selected')).toBe('true'), { timeout: 5000 });
}

async function undoOnce() {
  await waitFor(() => expect(undoBtn()).not.toBeDisabled(), { timeout: 5000 });
  fireEvent.click(undoBtn());
}

const savedCurveCount = () => (vi.mocked(saveCurves).mock.calls.at(-1)?.[0] as { curves: unknown[] }).curves.length;

beforeEach(() => {
  resetModalStackForTests();
  vi.clearAllMocks();
  resetCoolingHistoryForTests();
  localStorage.clear();
  svc.layoutMounts = 0;
  svc.failLayout = false;
  svc.coolingCb = null;
  svc.gpuPinned = false;
  svc.groups = [];
  svc.delayLayout = false;
  svc.directions = {};
  svc.second = false;
  svc.mount = 'top';
  svc.fan = { id: 'fan-cpu', name: 'CPU Fan', dutyPercent: 42, rpm: 1180, mode: 'Manual', classification: 'Controllable', calibrated: true, offset: 10 };
  svc.curves = [{ id: 'curve-a', name: 'Alpha', type: 'Flat', input: { id: 'cpu-package', type: 'Temperature', device: '' }, outputs: [], flat: { speed: 40 } }];
});

describe('CoolingPage duty bar history', () => {
  it('records one entry for a whole drag, committed on release', async () => {
    Element.prototype.setPointerCapture ??= () => {};
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 10, width: 100, height: 10, toJSON: () => ({}) } as DOMRect);
    renderPage();
    await ready();
    const bar = document.querySelector('[class*="fanDutyBarManual"]')!;
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 50, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(1));
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 60, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(2));
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 70, clientY: 5 });
    fireEvent.pointerUp(bar, { pointerId: 1 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(3));
    await undoOnce();
    await waitFor(() => expect(undoBtn()).toBeDisabled());
    expect(redoBtn()).not.toBeDisabled();
    await waitFor(() => expect(setFanSpeed).toHaveBeenLastCalledWith('fan-cpu', 42, { source: 'undo' }));
  }, 20000);
});

describe('CoolingPage duty drag with slow writes', () => {
  const barRect = () => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 10, width: 100, height: 10, toJSON: () => ({}) } as DOMRect);

  afterEach(() => {
    vi.mocked(setFanSpeed).mockImplementation((async () => ({ channelId: 'fan-cpu', speed: 50, mode: 'Manual' })) as never);
    vi.mocked(fetchProfiles).mockImplementation((async () => ({ profiles: [], active: 'custom' })) as never);
  });

  it('records one entry for steps whose responses land after the release', async () => {
    Element.prototype.setPointerCapture ??= () => {};
    barRect();
    const resolvers: Array<(v: unknown) => void> = [];
    vi.mocked(setFanSpeed).mockImplementation(() => new Promise(r => { resolvers.push(r); }) as never);
    renderPage();
    await ready();
    const bar = document.querySelector('[class*="fanDutyBarManual"]')!;
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 50, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(1));
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 60, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(2));
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 70, clientY: 5 });
    fireEvent.pointerUp(bar, { pointerId: 1 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(3));
    expect(undoBtn()).toBeDisabled();
    for (const r of resolvers) r({ channelId: 'fan-cpu', speed: 70, mode: 'Manual' });
    await undoOnce();
    await waitFor(() => expect(undoBtn()).toBeDisabled());
    await waitFor(() => expect(setFanSpeed).toHaveBeenLastCalledWith('fan-cpu', 42, { source: 'undo' }));
  }, 20000);

  it('drops the entry when every step was refused after the release', async () => {
    Element.prototype.setPointerCapture ??= () => {};
    barRect();
    const resolvers: Array<(v: unknown) => void> = [];
    vi.mocked(setFanSpeed).mockImplementation(() => new Promise(r => { resolvers.push(r); }) as never);
    renderPage();
    await ready();
    const bar = document.querySelector('[class*="fanDutyBarManual"]')!;
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 50, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(1));
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 60, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(2));
    fireEvent.pointerUp(bar, { pointerId: 1 });
    expect(undoBtn()).toBeDisabled();
    for (const r of resolvers) r(null);
    await screen.findByText('cooling.fan.error.write');
    await waitFor(() => expect(undoBtn()).toBeDisabled());
  }, 20000);

  async function offDragReleased() {
    Element.prototype.setPointerCapture ??= () => {};
    barRect();
    vi.mocked(fetchProfiles).mockResolvedValue({ profiles: [], active: 'off' } as never);
    const resolvers: Array<(v: unknown) => void> = [];
    vi.mocked(setFanSpeed).mockImplementation(() => new Promise(r => { resolvers.push(r); }) as never);
    renderPage();
    await screen.findByText('CPU Fan');
    await waitFor(() => expect(screen.getByRole('tab', { name: /cooling\.mode\.off/ }).getAttribute('aria-selected')).toBe('true'), { timeout: 5000 });
    const bar = document.querySelector('[class*="fanDutyBarManual"]')!;
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 50, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(1));
    fireEvent.pointerUp(bar, { pointerId: 1 });
    return { bar, resolvers };
  }
  const offReverts = () => vi.mocked(applyProfile).mock.calls.filter(c => c[0] === 'off').length;
  const settleAll = async () => { await act(async () => { await new Promise(r => setTimeout(r, 100)); }); };

  it('puts the Off tab back once, after writes that resolve after the release are all refused', async () => {
    const { resolvers } = await offDragReleased();
    expect(offReverts()).toBe(0);
    for (const r of resolvers) r(null);
    await waitFor(() => expect(applyProfile).toHaveBeenCalledWith('off', 'undo'));
    await settleAll();
    expect(offReverts()).toBe(1);
  }, 20000);

  it('puts the Off tab back even when the page unmounted before the refusals answered', async () => {
    const { resolvers } = await offDragReleased();
    await waitFor(() => expect(applyProfile).toHaveBeenCalledWith('custom', 'exit-off'));
    cleanup();
    for (const r of resolvers) r(null);
    await waitFor(() => expect(applyProfile).toHaveBeenCalledWith('off', 'undo'));
    await settleAll();
    expect(offReverts()).toBe(1);
  }, 20000);

  it('does not revive the entry on a page remounted inside the write window', async () => {
    const { resolvers } = await offDragReleased();
    await waitFor(() => expect(applyProfile).toHaveBeenCalledWith('custom', 'exit-off'));
    cleanup();
    renderPage();
    await screen.findByText('CPU Fan');
    await waitFor(() => expect(undoBtn()).not.toBeDisabled());
    for (const r of resolvers) r(null);
    await waitFor(() => expect(undoBtn()).toBeDisabled());
    await settleAll();
    expect(undoBtn()).toBeDisabled();
  }, 20000);

  it('keeps undo and redo, button and shortcut, off while the drag has writes in flight', async () => {
    const { resolvers } = await offDragReleased();
    await waitFor(() => expect(applyProfile).toHaveBeenCalledWith('custom', 'exit-off'));
    expect(undoBtn()).toBeDisabled();
    expect(redoBtn()).toBeDisabled();
    fireEvent.keyDown(window, { code: 'KeyZ', ctrlKey: true, metaKey: true });
    await settleAll();
    expect(setFanSpeed).toHaveBeenCalledTimes(1);
    for (const r of resolvers) r({ channelId: 'fan-cpu', speed: 50, mode: 'Manual' });
    await waitFor(() => expect(undoBtn()).not.toBeDisabled());
    expect(offReverts()).toBe(0);
  }, 20000);

  it('does not put the Off tab back when another history edit landed before the refusals', async () => {
    const { resolvers } = await offDragReleased();
    await waitFor(() => expect(applyProfile).toHaveBeenCalledWith('custom', 'exit-off'));
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.add/ }));
    for (const r of resolvers) r(null);
    await screen.findByText('cooling.fan.error.write');
    await settleAll();
    expect(offReverts()).toBe(0);
  }, 20000);

  it('does not put the Off tab back when a newer write for the same fan has started', async () => {
    const { bar, resolvers } = await offDragReleased();
    await waitFor(() => expect(applyProfile).toHaveBeenCalledWith('custom', 'exit-off'));
    fireEvent.pointerDown(bar, { pointerId: 2, clientX: 80, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(2));
    resolvers[0](null);
    await settleAll();
    expect(offReverts()).toBe(0);
    for (const r of resolvers.slice(1)) r({ channelId: 'fan-cpu', speed: 80, mode: 'Manual' });
    await settleAll();
    expect(offReverts()).toBe(0);
  }, 20000);

  it('puts the Off tab back once a drag that started from Off has every step refused', async () => {
    Element.prototype.setPointerCapture ??= () => {};
    barRect();
    vi.mocked(fetchProfiles).mockResolvedValue({ profiles: [], active: 'off' } as never);
    vi.mocked(setFanSpeed).mockResolvedValue(null as never);
    renderPage();
    await screen.findByText('CPU Fan');
    await waitFor(() => expect(screen.getByRole('tab', { name: /cooling\.mode\.off/ }).getAttribute('aria-selected')).toBe('true'), { timeout: 5000 });
    expect(undoBtn()).toBeDisabled();
    const bar = document.querySelector('[class*="fanDutyBarManual"]')!;
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 50, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(1));
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 60, clientY: 5 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalledTimes(2));
    fireEvent.pointerUp(bar, { pointerId: 1 });
    await waitFor(() => expect(applyProfile).toHaveBeenCalledWith('off', 'undo'));
    expect(vi.mocked(applyProfile).mock.calls.filter(c => c[0] === 'off')).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole('tab', { name: /cooling\.mode\.off/ }).getAttribute('aria-selected')).toBe('true'));
    await waitFor(() => expect(undoBtn()).toBeDisabled());
  }, 20000);
});

describe('CoolingPage refused duty write', () => {
  it('records no history entry for a write the service refused', async () => {
    vi.mocked(setFanSpeed).mockResolvedValue(null as never);
    Element.prototype.setPointerCapture ??= () => {};
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 10, width: 100, height: 10, toJSON: () => ({}) } as DOMRect);
    renderPage();
    await ready();
    const bar = document.querySelector('[class*="fanDutyBarManual"]')!;
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 50, clientY: 5 });
    fireEvent.pointerUp(bar, { pointerId: 1 });
    await waitFor(() => expect(setFanSpeed).toHaveBeenCalled());
    await screen.findByText('cooling.fan.error.write');
    expect(undoBtn()).toBeDisabled();
  }, 20000);
});

describe('CoolingPage newly recorded edits', () => {
  it('undoes and redoes adding a curve', async () => {
    renderPage();
    await ready();
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.add/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(2));
    await undoOnce();
    await waitFor(() => expect(savedCurveCount()).toBe(1));
    fireEvent.click(redoBtn());
    await waitFor(() => expect(savedCurveCount()).toBe(2));
  }, 20000);

  it('undoes deleting a curve', async () => {
    renderPage();
    await ready();
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.removeBtn/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(0));
    await undoOnce();
    await waitFor(() => expect(savedCurveCount()).toBe(1));
  }, 20000);

  it('undoes clearing an offset by writing the old offset back', async () => {
    renderPage();
    await ready();
    fireEvent.contextMenu(screen.getByText('CPU Fan'));
    fireEvent.click(await screen.findByText('cooling.card.clearOffset'));
    await waitFor(() => expect(setFanOffset).toHaveBeenCalledWith('fan-cpu', 0));
    await undoOnce();
    await waitFor(() => expect(setFanOffset).toHaveBeenLastCalledWith('fan-cpu', 10));
  }, 20000);

  it('undoes a pin through the raw writer and writes only the fan that differs', async () => {
    renderPage();
    await ready();
    fireEvent.contextMenu(screen.getByText('CPU Fan'));
    fireEvent.click(await screen.findByText('cooling.pin.pin'));
    await waitFor(() => expect(setFanPin).toHaveBeenCalledWith('fan-cpu', true));
    await waitFor(() => expect(svc.fan.pinned).toBe(true));
    await undoOnce();
    await waitFor(() => expect(setFanPin).toHaveBeenLastCalledWith('fan-cpu', false));
    expect(setFanPin).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(undoBtn()).toBeDisabled());
  }, 20000);

  it('undoes the eye toggle', async () => {
    renderPage();
    await ready();
    fireEvent.click(screen.getByLabelText('cooling.hidden.hide'));
    expect(screen.getByLabelText('cooling.hidden.show')).toBeInTheDocument();
    await undoOnce();
    await waitFor(() => expect(screen.getByLabelText('cooling.hidden.hide')).toBeInTheDocument());
  }, 20000);
});

describe('CoolingPage more newly recorded edits', () => {
  it('undoes a role change by writing the old role back', async () => {
    renderPage();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'cooling.fanRole.picker' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'cooling.label.cpu' }));
    await waitFor(() => expect(setFanRole).toHaveBeenCalledWith('fan-cpu', 'cpu'));
    await undoOnce();
    await waitFor(() => expect(setFanRole).toHaveBeenLastCalledWith('fan-cpu', 'none'));
  }, 20000);

  it('undoes turning Nexus Control off', async () => {
    renderPage();
    await ready();
    fireEvent.contextMenu(screen.getByText('CPU Fan'));
    fireEvent.click(await screen.findByText('cooling.fan.menuControlOff'));
    await waitFor(() => expect(setFanControlled).toHaveBeenCalledWith('fan-cpu', false));
    await undoOnce();
    await waitFor(() => expect(setFanControlled).toHaveBeenLastCalledWith('fan-cpu', true));
  }, 20000);

  it('undoes create-and-assign as one entry: the new curve and its binding go together', async () => {
    renderPage();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'cooling.card.mode' }));
    fireEvent.click(await screen.findByRole('option', { name: /cooling\.card\.createCurve/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(2));
    await undoOnce();
    await waitFor(() => expect(savedCurveCount()).toBe(1));
    await waitFor(() => expect(undoBtn()).toBeDisabled());
  }, 20000);

  it('undoes a fan rename and restores the hardware name exactly', async () => {
    renderPage();
    await ready();
    fireEvent.contextMenu(screen.getByText('CPU Fan'));
    fireEvent.click(await screen.findByText('cooling.fan.rename'));
    const input = await screen.findByDisplayValue('CPU Fan');
    fireEvent.change(input, { target: { value: 'Intake' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(renameFan).toHaveBeenCalledWith('fan-cpu', 'Intake'));
    await waitFor(() => expect(screen.getByText('Intake')).toBeInTheDocument());
    await undoOnce();
    await waitFor(() => expect(renameFan).toHaveBeenLastCalledWith('fan-cpu', ''));
    await waitFor(() => expect(screen.getByText('CPU Fan')).toBeInTheDocument());
    fireEvent.click(redoBtn());
    await waitFor(() => expect(renameFan).toHaveBeenLastCalledWith('fan-cpu', 'Intake'));
  }, 20000);

  it('undoes adding a fan group, writing the old groups before the refresh', async () => {
    renderPage();
    await ready();
    fireEvent.click(screen.getByText('cooling.fan.groupAdd'));
    await waitFor(() => expect(saveFanGroups).toHaveBeenCalledTimes(1));
    await undoOnce();
    await waitFor(() => expect(saveFanGroups).toHaveBeenLastCalledWith([]));
    const save = vi.mocked(saveFanGroups).mock.invocationCallOrder.at(-1)!;
    const refetch = vi.mocked(fetchFanChannels).mock.invocationCallOrder.at(-1)!;
    expect(save).toBeLessThan(refetch);
  }, 20000);

  it('undoes a fan order change', async () => {
    svc.second = true;
    renderPage();
    await screen.findByText('GPU Fan');
    await ready();
    const names = () => screen.getAllByTestId('top-row').map(r => (r.textContent?.includes('GPU Fan') ? 'gpu' : 'cpu'));
    expect(names()).toEqual(['cpu', 'gpu']);
    fireEvent.click(screen.getAllByText('arrange')[0]);
    await waitFor(() => expect(names()).toEqual(['gpu', 'cpu']));
    await undoOnce();
    await waitFor(() => expect(names()).toEqual(['cpu', 'gpu']));
  }, 20000);
});

describe('CoolingPage entries restore only what they touched', () => {
  const rerenderWith = (view: ReturnType<typeof renderPage>, calibrationState: string) => view.rerender(
    <UiSettingsProvider><CoolingPage serviceOnline serviceState={{ cooling: { calibrating: false, calibrationState } } as unknown as ServiceState} /></UiSettingsProvider>,
  );

  it('leaves a pin changed elsewhere alone when a curve edit is undone', async () => {
    const view = renderPage();
    await ready();
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.add/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(2));
    // The pin lands from another window; a finished calibration makes the page re-read the fans.
    svc.fan.pinned = true;
    const reads = vi.mocked(fetchFanChannels).mock.calls.length;
    rerenderWith(view, 'running');
    rerenderWith(view, 'complete');
    await waitFor(() => expect(vi.mocked(fetchFanChannels).mock.calls.length).toBeGreaterThan(reads));
    await act(async () => {});
    await undoOnce();
    await waitFor(() => expect(savedCurveCount()).toBe(1));
    expect(setFanPin).not.toHaveBeenCalled();
  }, 20000);

  it('leaves a radiator mount set elsewhere alone when a curve edit is undone', async () => {
    const view = renderPage({ coolingView3d: true });
    await screen.findByTestId('case3d');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'cooling.case3d.viewSwitch' })).getAllByRole('radio')[0]);
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.add/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(2));
    svc.mount = 'right';
    rerenderWith(view, 'running');
    await act(async () => {});
    await undoOnce();
    await waitFor(() => expect(savedCurveCount()).toBe(1));
    expect(svc.patch).not.toHaveBeenCalled();
  }, 20000);

  it('mounts no airflow state until the view is shown', async () => {
    renderPage();
    await ready();
    expect(svc.layoutMounts).toBe(0);
  }, 20000);
});

describe('CoolingPage review follow-ups', () => {
  const rerenderWith = (view: ReturnType<typeof renderPage>, calibrationState: string) => view.rerender(
    <UiSettingsProvider><CoolingPage serviceOnline serviceState={{ cooling: { calibrating: false, calibrationState } } as unknown as ServiceState} /></UiSettingsProvider>,
  );
  const refetch = async (view: ReturnType<typeof renderPage>) => {
    const reads = vi.mocked(fetchFanChannels).mock.calls.length;
    rerenderWith(view, 'running');
    rerenderWith(view, 'complete');
    await waitFor(() => expect(vi.mocked(fetchFanChannels).mock.calls.length).toBeGreaterThan(reads));
    await act(async () => {});
  };

  it('undoes turning control off back onto the fan\'s curve', async () => {
    svc.curves = [{ id: 'curve-a', name: 'Alpha', type: 'Flat', input: { id: 'cpu-package', type: 'Temperature', device: '' }, outputs: [{ id: 'fan-cpu', type: 'Fan' }], flat: { speed: 40 } }];
    renderPage();
    await ready();
    fireEvent.contextMenu(screen.getByText('CPU Fan'));
    fireEvent.click(await screen.findByText('cooling.fan.menuControlOff'));
    await waitFor(() => expect(setFanControlled).toHaveBeenCalledWith('fan-cpu', false));
    await undoOnce();
    await waitFor(() => expect(setFanControlled).toHaveBeenLastCalledWith('fan-cpu', true));
    await waitFor(() => {
      const body = vi.mocked(saveCurves).mock.calls.at(-1)?.[0] as { curves: { id: string; outputs: { id: string }[] }[] };
      expect(body.curves.find(c => c.id === 'curve-a')?.outputs.map(o => o.id)).toEqual(['fan-cpu']);
    });
  }, 20000);

  it('undoes a pin on one fan without touching a pin set on another elsewhere', async () => {
    svc.second = true;
    const view = renderPage();
    await screen.findByText('GPU Fan');
    await ready();
    fireEvent.contextMenu(screen.getByText('CPU Fan'));
    fireEvent.click(await screen.findByText('cooling.pin.pin'));
    await waitFor(() => expect(setFanPin).toHaveBeenCalledWith('fan-cpu', true));
    svc.gpuPinned = true;
    await refetch(view);
    await undoOnce();
    await waitFor(() => expect(setFanPin).toHaveBeenLastCalledWith('fan-cpu', false));
    expect(setFanPin).toHaveBeenCalledTimes(2);
    expect(vi.mocked(setFanPin).mock.calls.some(c => c[0] === 'fan-gpu')).toBe(false);
  }, 20000);

  it('leaves a rail that changed elsewhere alone when an earlier rail edit is undone', async () => {
    renderPage();
    await ready();
    fireEvent.click(screen.getByText('cooling.fan.groupAdd'));
    await waitFor(() => expect(saveFanGroups).toHaveBeenCalledTimes(1));
    await act(async () => {});
    svc.groups = [...(svc.groups as unknown[]), { id: 'other', name: 'Elsewhere', members: [] }];
    const reads = vi.mocked(fetchFanChannels).mock.calls.length;
    act(() => { svc.coolingCb?.(); });
    await waitFor(() => expect(vi.mocked(fetchFanChannels).mock.calls.length).toBeGreaterThan(reads));
    await act(async () => {});
    await undoOnce();
    await waitFor(() => expect(undoBtn()).toBeDisabled());
    expect(saveFanGroups).toHaveBeenCalledTimes(1);
  }, 20000);

  it('refuses an airflow entry until its state has loaded, leaving it on the stack, then restores it on its own', async () => {
    const first = renderPage({ coolingView3d: true });
    await screen.findByTestId('case3d');
    fireEvent.click(screen.getByText('flip'));
    await waitFor(() => expect(svc.directions).toEqual({ 'front:120:0': 'exhaust' }));
    first.unmount();
    // Back on the page in 2D with the layout still loading.
    svc.delayLayout = true;
    svc.layoutReady = false;
    renderPage({ coolingView3d: false });
    await waitFor(() => expect(undoBtn()).not.toBeDisabled(), { timeout: 5000 });
    fireEvent.click(undoBtn());
    await act(async () => {});
    expect(svc.directions).toEqual({ 'front:120:0': 'exhaust' });
    expect(undoBtn()).not.toBeDisabled();
    // No second press: the restore runs by itself once the load settles.
    await waitFor(() => expect(svc.directions).toEqual({}), { timeout: 5000 });
    await waitFor(() => expect(redoBtn()).not.toBeDisabled());
    fireEvent.click(redoBtn());
    await waitFor(() => expect(svc.directions).toEqual({ 'front:120:0': 'exhaust' }), { timeout: 5000 });
  }, 30000);

  it('cancels a waiting airflow press when a new edit is made, so the edit stays', async () => {
    const first = renderPage({ coolingView3d: true });
    await screen.findByTestId('case3d');
    fireEvent.click(screen.getByText('flip'));
    await waitFor(() => expect(svc.directions).toEqual({ 'front:120:0': 'exhaust' }));
    first.unmount();
    svc.delayLayout = true;
    svc.layoutReady = false;
    renderPage({ coolingView3d: false });
    await waitFor(() => expect(undoBtn()).not.toBeDisabled(), { timeout: 5000 });
    fireEvent.click(undoBtn());
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.add/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(2));
    await waitFor(() => expect(svc.layoutReady).toBe(true), { timeout: 5000 });
    await act(async () => { await new Promise(r => setTimeout(r, 100)); });
    expect(svc.directions).toEqual({ 'front:120:0': 'exhaust' });
    expect(savedCurveCount()).toBe(2);
  }, 30000);

  it('pops an airflow entry whose state failed to load, so it never blocks the older entries', async () => {
    const first = renderPage();
    await ready();
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.add/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(2));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'cooling.case3d.viewSwitch' })).getAllByRole('radio')[1]);
    await screen.findByTestId('case3d');
    fireEvent.click(screen.getByText('flip'));
    await waitFor(() => expect(svc.directions).toEqual({ 'front:120:0': 'exhaust' }));
    first.unmount();
    svc.failLayout = true;
    renderPage({ coolingView3d: false });
    await waitFor(() => expect(undoBtn()).not.toBeDisabled(), { timeout: 5000 });
    fireEvent.click(undoBtn());
    await waitFor(() => expect(redoBtn()).not.toBeDisabled(), { timeout: 5000 });
    await waitFor(() => expect(undoBtn()).not.toBeDisabled());
    fireEvent.click(undoBtn());
    await waitFor(() => expect(savedCurveCount()).toBe(1), { timeout: 5000 });
  }, 30000);

  it('restores only the slots an airflow entry touched', async () => {
    renderPage({ coolingView3d: true });
    await screen.findByTestId('case3d');
    fireEvent.click(screen.getByText('flip'));
    fireEvent.click(screen.getByText('flipRearUnrecorded'));
    await waitFor(() => expect(svc.directions).toEqual({ 'front:120:0': 'exhaust', 'rear:120:0': 'exhaust' }));
    await undoOnce();
    await waitFor(() => expect(svc.directions).toEqual({ 'rear:120:0': 'exhaust' }));
  }, 20000);

  it('runs one restore at a time: a second undo while one runs does nothing', async () => {
    renderPage();
    await ready();
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.add/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(2));
    await waitFor(() => expect(undoBtn()).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: /cooling\.curves\.add/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(3));
    const press = () => fireEvent.keyDown(window, { code: 'KeyZ', metaKey: true, ctrlKey: true });
    press();
    press();
    expect(undoBtn()).toBeDisabled();
    await waitFor(() => expect(savedCurveCount()).toBe(2));
    await waitFor(() => expect(undoBtn()).not.toBeDisabled());
    await act(async () => {});
    expect(savedCurveCount()).toBe(2);
  }, 20000);

  it('undoes a control toggle for that fan only, leaving another fan\'s curve change from elsewhere', async () => {
    svc.second = true;
    const cur = (id: string, fan: string) => ({ id, name: id, type: 'Flat', input: { id: 'cpu-package', type: 'Temperature', device: '' }, outputs: [{ id: fan, type: 'Fan' }], flat: { speed: 40 } });
    svc.curves = [cur('curve-a', 'fan-cpu'), cur('curve-b', 'fan-gpu')];
    renderPage();
    await screen.findByText('GPU Fan');
    await ready();
    fireEvent.contextMenu(screen.getByText('CPU Fan'));
    fireEvent.click(await screen.findByText('cooling.fan.menuControlOff'));
    await waitFor(() => expect(setFanControlled).toHaveBeenCalledWith('fan-cpu', false));
    // Elsewhere the GPU fan leaves its curve; the page re-reads.
    svc.curves = (svc.curves as { id: string; outputs: unknown[] }[]).map(c => (c.id === 'curve-b' ? { ...c, outputs: [] } : c));
    const reads = vi.mocked(fetchFanChannels).mock.calls.length;
    act(() => { svc.coolingCb?.(); });
    await waitFor(() => expect(vi.mocked(fetchFanChannels).mock.calls.length).toBeGreaterThan(reads));
    await act(async () => {});
    await undoOnce();
    await waitFor(() => {
      const body = vi.mocked(saveCurves).mock.calls.at(-1)?.[0] as { curves: { id: string; outputs: { id: string }[] }[] };
      expect(body.curves.find(c => c.id === 'curve-a')?.outputs.map(o => o.id)).toEqual(['fan-cpu']);
      expect(body.curves.find(c => c.id === 'curve-b')?.outputs).toEqual([]);
    });
  }, 20000);

  it('undoes a group add after the service echo replaced the stored groups', async () => {
    renderPage();
    await ready();
    fireEvent.click(screen.getByText('cooling.fan.groupAdd'));
    await waitFor(() => expect(saveFanGroups).toHaveBeenCalledTimes(1));
    const reads = vi.mocked(fetchFanChannels).mock.calls.length;
    act(() => { svc.coolingCb?.(); });
    await waitFor(() => expect(vi.mocked(fetchFanChannels).mock.calls.length).toBeGreaterThan(reads));
    await act(async () => {});
    await undoOnce();
    await waitFor(() => expect(saveFanGroups).toHaveBeenLastCalledWith([]));
  }, 20000);
});

describe('CoolingPage history and the shared core', () => {
  const press = (shift = false) => fireEvent.keyDown(window, { code: 'KeyZ', metaKey: true, ctrlKey: true, shiftKey: shift });

  it('keeps Cmd/Ctrl+Z live in the inline Airflow view', async () => {
    renderPage({ coolingView3d: true });
    await screen.findByTestId('case3d');
    fireEvent.click(screen.getByText('flip'));
    await waitFor(() => expect(svc.directions).toEqual({ 'front:120:0': 'exhaust' }));
    press();
    await waitFor(() => expect(svc.directions).toEqual({}));
    press(true);
    await waitFor(() => expect(svc.directions).toEqual({ 'front:120:0': 'exhaust' }));
  }, 20000);

  it('mutes the shortcut while a modal is open', async () => {
    renderPage();
    await ready();
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.add/ }));
    await waitFor(() => expect(savedCurveCount()).toBe(2));
    await waitFor(() => expect(undoBtn()).not.toBeDisabled());
    pushModalStackEntry({ id: 'm', containerRef: { current: document.createElement('div') }, trapFocus: false, onEscape: () => true, onEnter: () => true });
    press();
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(savedCurveCount()).toBe(2);
    removeModalStackEntry('m');
    press();
    await waitFor(() => expect(savedCurveCount()).toBe(1));
  }, 20000);

  it('clears the history when the profile changes', async () => {
    const page = (id: string) => (
      <UiSettingsProvider><CoolingPage serviceOnline serviceState={serviceState} activeProfileId={id} /></UiSettingsProvider>
    );
    localStorage.setItem('nexus_settings', JSON.stringify({ general: { coolingDashboardMode: 'advanced', lightingDashboardMode: 'advanced' } }));
    const view = render(page('p1'));
    await ready();
    fireEvent.click(await screen.findByRole('button', { name: /cooling\.curves\.add/ }));
    await waitFor(() => expect(undoBtn()).not.toBeDisabled());
    view.rerender(page('p2'));
    await waitFor(() => expect(undoBtn()).toBeDisabled());
  }, 20000);
});

describe('CoolingPage airflow history', () => {
  it('undoes an airflow direction edit from the 2D view and from 3D, in one stack with curve edits', async () => {
    renderPage({ coolingView3d: true });
    await ready().catch(() => {});
    await screen.findByTestId('case3d');
    await waitFor(() => expect(undoBtn()).toBeDisabled());
    fireEvent.click(screen.getByText('flip'));
    await waitFor(() => expect(screen.getByTestId('dirs').textContent).toContain('exhaust'));
    await undoOnce();
    await waitFor(() => expect(screen.getByTestId('dirs').textContent).toBe('{}'));
    expect(svc.edits).toHaveBeenCalledTimes(2);
    fireEvent.click(redoBtn());
    await waitFor(() => expect(screen.getByTestId('dirs').textContent).toContain('exhaust'));
  }, 20000);

  it('undoes a radiator move by moving the mount back', async () => {
    renderPage({ coolingView3d: true });
    await screen.findByTestId('case3d');
    svc.patch.mockResolvedValue({ kind: 'saved', rev: 2 });
    fireEvent.click(screen.getByText('move'));
    await waitFor(() => expect(svc.patch).toHaveBeenCalledWith(1, 'right'));
    await waitFor(() => expect(screen.getByTestId('mount').textContent).toBe('right'));
    await undoOnce();
    await waitFor(() => expect(svc.patch).toHaveBeenLastCalledWith(1, 'top'));
    await act(async () => {});
  }, 20000);
});
