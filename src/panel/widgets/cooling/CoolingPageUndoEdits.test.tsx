import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UiSettingsProvider } from '../../../hooks/useUiSettings';
import type { ServiceState } from '../../../types/service';
import { CoolingPage, resetCoolingHistoryForTests } from './CoolingPage';
import { allowSlowAsyncUtils } from '../../../__tests__/slowAsyncUtils';

// Rendered outside I18nProvider, so t() falls back to raw keys.

allowSlowAsyncUtils();

const svc = vi.hoisted(() => ({
  fan: { id: 'fan-cpu', name: 'CPU Fan', dutyPercent: 42, rpm: 1180, mode: 'Manual', classification: 'Controllable', calibrated: true, offset: 10 } as Record<string, unknown>,
  curves: [] as unknown[],
  patch: vi.fn(),
  edits: vi.fn(),
}));

vi.mock('../../../api/cooling', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../api/cooling')>();
  return {
    ...original,
    fetchFanChannels: vi.fn(async () => ({ channels: [{ ...svc.fan }] })),
    fetchTemperatureSources: vi.fn(async () => ({ sources: [{ id: 'cpu-package', name: 'CPU Package', category: 'CPU', value: 52 }] })),
    fetchCurves: vi.fn(async () => ({ globalSpeedModifier: 1, curves: svc.curves })),
    fetchProfiles: vi.fn(async () => ({ profiles: [], active: 'custom' })),
    fetchCalibrationResults: vi.fn(async () => ({ results: [] })),
    applyProfile: vi.fn(async () => undefined),
    saveCurves: vi.fn(async (body: { curves: unknown[] }) => { svc.curves = body.curves; return undefined; }),
    releaseFanAuto: vi.fn(async () => undefined),
    setFanSpeed: vi.fn(async () => undefined),
    setFanPin: vi.fn(async (_id: string, pinned: boolean) => { svc.fan.pinned = pinned; return undefined; }),
    setFanControlled: vi.fn(async (_id: string, controlled: boolean) => { svc.fan.controlled = controlled; return undefined; }),
    setFanRole: vi.fn(async (_id: string, role: string) => { svc.fan.role = role; return undefined; }),
    setFanOffset: vi.fn(async (_id: string, offset: number) => { svc.fan.offset = offset; return undefined; }),
    fetchCoolingPresets: vi.fn(async () => ({ presets: [], activeId: null })),
    updateCoolingPreset: vi.fn(async () => undefined),
  };
});

vi.mock('../../../api/pcSetup', async importOriginal => ({ ...(await importOriginal<typeof import('../../../api/pcSetup')>()), patchPcSetupRadiator: (...args: unknown[]) => svc.patch(...args) }));
vi.mock('../../../hooks/usePcSetupRecord', () => ({ usePcSetupRecord: () => ({ record: { rev: 1, setup: { version: 1, case: { radiatorMount: 'top' }, items: [], resolved: { objects: [], caseLayout: null } } }, loaded: true }) }));
// A stateful stand-in for the service-backed layout store, so a restore is observable.
vi.mock('../../../hooks/useCoolingLayout', () => ({
  useCoolingLayout: () => {
    const [layout, set] = useState({ directions: {} as Record<string, string>, bindings: [] as unknown[], tests: [] as unknown[] });
    return { layout, settled: true, failed: false, edit: (m: (l: typeof layout) => typeof layout) => { svc.edits(); set(cur => m(cur)); } };
  },
}));

type Shared = { layout: { layout: { directions: Record<string, string> }; edit: (m: (l: never) => unknown) => void }; radiator: { mountChoice: string | null; move: (m: string) => void } };
vi.mock('./case3d/CoolingCase3D', () => ({
  CoolingCase3D: (p: { shared: Shared; onBeforeEdit: () => void }) => (
    <div data-testid="case3d">
      <span data-testid="dirs">{JSON.stringify(p.shared.layout.layout.directions)}</span>
      <span data-testid="mount">{p.shared.radiator.mountChoice}</span>
      <button onClick={() => { p.onBeforeEdit(); p.shared.layout.edit(l => ({ ...(l as object), directions: { 'front:120:0': 'exhaust' } }) as never); }}>flip</button>
      <button onClick={() => { p.onBeforeEdit(); p.shared.radiator.move('right'); }}>move</button>
    </div>
  ),
}));

import { saveCurves, setFanOffset, setFanPin, setFanSpeed } from '../../../api/cooling';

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
  vi.clearAllMocks();
  resetCoolingHistoryForTests();
  localStorage.clear();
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
