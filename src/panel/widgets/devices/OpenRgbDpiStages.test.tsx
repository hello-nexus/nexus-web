import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DpiStagesState, DpiStagesWrite } from '../../../api/openRgbDpiStages';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key} ${JSON.stringify(v)}` : key) }),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => undefined }));

const api = vi.hoisted(() => ({ fetchDpiStages: vi.fn(), putDpiStages: vi.fn(), resetDpiStages: vi.fn() }));
vi.mock('../../../api/openRgbDpiStages', () => api);

import { OpenRgbDpiStages } from './OpenRgbDpiStages';

const stage = (dpi: number, color = '#00ffff') => ({ dpi, color });
const DEFAULTS = [stage(1000), stage(2000), stage(4000)];
const state = (over: Partial<DpiStagesState> = {}): DpiStagesState => ({
  deviceId: 'openrgb-s-1', editable: true, minDpi: 100, maxDpi: 18000, stepDpi: 1, maxStages: 4,
  currentStage: 1, custom: false, stages: DEFAULTS, defaults: DEFAULTS, ...over,
});
const ok = (s: DpiStagesState): DpiStagesWrite => ({ ok: true, state: s });

async function mount() {
  const view = render(<OpenRgbDpiStages deviceId="openrgb-s-1" name="Dark Core" />);
  await act(async () => { await Promise.resolve(); });
  return view;
}
const rows = () => screen.queryAllByRole('slider') as HTMLInputElement[];

describe('OpenRgbDpiStages', () => {
  beforeEach(() => {
    Object.values(api).forEach(f => f.mockReset());
    api.fetchDpiStages.mockResolvedValue(state());
  });

  it('renders nothing unless the service says the stages are editable', async () => {
    api.fetchDpiStages.mockResolvedValue(state({ editable: false, stages: [] }));
    const first = await mount();
    expect(screen.queryByText('devices.openrgb.dpiStages')).toBeNull();
    first.unmount();
    api.fetchDpiStages.mockResolvedValue(null);
    await mount();
    expect(rows()).toHaveLength(0);
  });

  it('lists one slider per stage in order and marks the current one once', async () => {
    await mount();
    expect(rows().map(r => r.value)).toEqual(['1000', '2000', '4000']);
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });

  it('adds a stage with the next higher DPI and the previous color, and sends the whole list', async () => {
    api.putDpiStages.mockResolvedValue(ok(state({ stages: [...DEFAULTS, stage(8000)] })));
    await mount();
    fireEvent.click(screen.getByText('devices.openrgb.dpiAdd'));
    expect(api.putDpiStages).toHaveBeenCalledWith('openrgb-s-1', [...DEFAULTS, stage(8000)]);
    await waitFor(() => expect(rows()).toHaveLength(4));
  });

  it('disables add at the stage limit and remove at one stage', async () => {
    api.fetchDpiStages.mockResolvedValue(state({ maxStages: 3 }));
    const first = await mount();
    expect((screen.getByText('devices.openrgb.dpiAdd').closest('button') as HTMLButtonElement).disabled).toBe(true);
    first.unmount();
    api.fetchDpiStages.mockResolvedValue(state({ stages: [stage(800)] }));
    await mount();
    const remove = screen.getAllByRole('button').filter(b => b.getAttribute('aria-label')?.startsWith('devices.openrgb.dpiRemove'));
    expect(remove).toHaveLength(1);
    expect((remove[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it('removes a stage', async () => {
    api.putDpiStages.mockResolvedValue(ok(state({ stages: [DEFAULTS[0], DEFAULTS[2]] })));
    await mount();
    fireEvent.click(screen.getAllByRole('button').filter(b => b.getAttribute('aria-label')?.startsWith('devices.openrgb.dpiRemove'))[1]);
    expect(api.putDpiStages).toHaveBeenCalledWith('openrgb-s-1', [DEFAULTS[0], DEFAULTS[2]]);
  });

  it('shows the service message and reverts when a write is rejected', async () => {
    api.putDpiStages.mockResolvedValue({ ok: false, status: 400, msg: 'stage 4: dpi must be 100..18000' });
    await mount();
    fireEvent.click(screen.getByText('devices.openrgb.dpiAdd'));
    expect(await screen.findByText('devices.openrgb.dpiInvalid')).toBeTruthy();
    expect(screen.queryByText('stage 4: dpi must be 100..18000')).toBeNull();
    expect(rows().map(r => r.value)).toEqual(['1000', '2000', '4000']);
  });

  it('maps a conflict to its own message and anything else to the generic one', async () => {
    api.putDpiStages.mockResolvedValue({ ok: false, status: 409, msg: 'x' });
    await mount();
    fireEvent.click(screen.getByText('devices.openrgb.dpiAdd'));
    expect(await screen.findByText('devices.openrgb.dpiOwnStages')).toBeTruthy();
    api.putDpiStages.mockResolvedValue({ ok: false, status: 0, msg: '' });
    fireEvent.click(screen.getByText('devices.openrgb.dpiAdd'));
    expect(await screen.findByText('devices.openrgb.dpiFailed')).toBeTruthy();
  });

  it('disables reset while no custom list is stored', async () => {
    await mount();
    expect((screen.getByText('devices.openrgb.dpiReset').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('resets to the defaults through the reset route', async () => {
    api.fetchDpiStages.mockResolvedValue(state({ custom: true, stages: [stage(800), stage(1600)] }));
    api.resetDpiStages.mockResolvedValue(ok(state()));
    await mount();
    fireEvent.click(screen.getByText('devices.openrgb.dpiReset'));
    expect(api.resetDpiStages).toHaveBeenCalledWith('openrgb-s-1');
    await waitFor(() => expect(rows().map(r => r.value)).toEqual(['1000', '2000', '4000']));
  });

  it('applies a drag once, on release', async () => {
    api.putDpiStages.mockResolvedValue(ok(state({ stages: [stage(1500), DEFAULTS[1], DEFAULTS[2]] })));
    await mount();
    const first = rows()[0];
    fireEvent.change(first, { target: { value: '1200' } });
    fireEvent.change(first, { target: { value: '1500' } });
    expect(api.putDpiStages).not.toHaveBeenCalled();
    fireEvent.pointerUp(first);
    fireEvent.keyUp(first, { key: 'ArrowRight' });
    await waitFor(() => expect(api.putDpiStages).toHaveBeenCalledTimes(1));
    expect(api.putDpiStages).toHaveBeenCalledWith('openrgb-s-1', [stage(1500), DEFAULTS[1], DEFAULTS[2]]);
  });
});
