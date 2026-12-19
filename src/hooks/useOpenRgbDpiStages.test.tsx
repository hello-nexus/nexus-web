import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DpiStagesState, DpiStagesWrite } from '../api/openRgbDpiStages';

const api = vi.hoisted(() => ({ fetchDpiStages: vi.fn(), putDpiStages: vi.fn(), resetDpiStages: vi.fn() }));
vi.mock('../api/openRgbDpiStages', () => api);
const topic = vi.hoisted(() => ({ cb: null as null | (() => void) }));
vi.mock('./useMultiplexSocket', () => ({ useTopicCallback: (_t: string, _e: boolean, cb: () => void) => { topic.cb = cb; } }));

import { useOpenRgbDpiStages } from './useOpenRgbDpiStages';

const state = (dpi: number, editable = true): DpiStagesState => ({
  deviceId: 'd', editable, minDpi: 100, maxDpi: 18000, stepDpi: 1, maxStages: 6, currentStage: 0,
  custom: true, stages: [{ dpi, color: '#00ffff' }], defaults: [{ dpi: 1000, color: '#00ffff' }],
});
const deferred = () => { let resolve!: (v: DpiStagesWrite) => void; const promise = new Promise<DpiStagesWrite>(r => { resolve = r; }); return { promise, resolve }; };

describe('useOpenRgbDpiStages', () => {
  beforeEach(() => { Object.values(api).forEach(f => f.mockReset()); });

  it('ignores an older write answer that arrives after a newer one', async () => {
    api.fetchDpiStages.mockResolvedValue(state(1000));
    const first = deferred();
    const second = deferred();
    api.putDpiStages.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useOpenRgbDpiStages('d', true));
    await act(async () => { await Promise.resolve(); });
    let a!: Promise<unknown>; let b!: Promise<unknown>;
    act(() => { a = result.current.save([{ dpi: 1500, color: '#00ffff' }]); b = result.current.save([{ dpi: 2500, color: '#00ffff' }]); });
    await act(async () => { second.resolve({ ok: true, state: state(2500) }); await b; });
    await act(async () => { first.resolve({ ok: true, state: state(1500) }); await a; });
    expect(result.current.state?.stages[0].dpi).toBe(2500);
  });

  it('refetches on a broadcast only while the mouse is editable', async () => {
    api.fetchDpiStages.mockResolvedValue(state(1000, false));
    renderHook(() => useOpenRgbDpiStages('d', true));
    await act(async () => { await Promise.resolve(); });
    expect(api.fetchDpiStages).toHaveBeenCalledTimes(1);
    act(() => { topic.cb?.(); });
    expect(api.fetchDpiStages).toHaveBeenCalledTimes(1);
  });

  it('keeps refetching on a broadcast after a failed first fetch', async () => {
    api.fetchDpiStages.mockResolvedValueOnce(null).mockResolvedValue(state(1000));
    const { result } = renderHook(() => useOpenRgbDpiStages('d', true));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.state).toBeNull();
    await act(async () => { topic.cb?.(); await Promise.resolve(); });
    expect(api.fetchDpiStages).toHaveBeenCalledTimes(2);
    expect(result.current.state?.editable).toBe(true);
  });

  it('keeps refetching on a broadcast for an editable mouse', async () => {
    api.fetchDpiStages.mockResolvedValue(state(1000));
    renderHook(() => useOpenRgbDpiStages('d', true));
    await act(async () => { await Promise.resolve(); });
    await act(async () => { topic.cb?.(); await Promise.resolve(); });
    expect(api.fetchDpiStages).toHaveBeenCalledTimes(2);
  });
});
