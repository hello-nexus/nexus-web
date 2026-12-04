// useSensors(glob): collects the readings the host streams for one subscription into a list sorted by id.

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSensors, type SensorReading } from '../../../sdk/runtime/hooks';

const reading = (id: string, ts: number, value = 1): SensorReading => ({
  id, name: id, type: 'Load', units: '%', value, formatted: `${value}%`, parentId: 'p', parentName: 'P', timestamp: ts,
});

let deliver: (r: unknown) => void;
const unsub = vi.fn();
const subscribe = vi.fn(async (_p: string, cb: (r: unknown) => void) => { deliver = cb; return unsub; });

beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as { nexus?: unknown }).nexus = { sensors: { subscribe, read: vi.fn() } };
});
afterEach(() => { cleanup(); vi.useRealTimers(); delete (globalThis as { nexus?: unknown }).nexus; subscribe.mockClear(); unsub.mockClear(); });

function mount(pattern: string) {
  const seen: SensorReading[][] = [];
  function Probe() { seen.push(useSensors(pattern)); return null; }
  const r = render(<Probe />);
  return { seen, ...r };
}

describe('useSensors', () => {
  it('subscribes with the glob and returns the matches sorted by id', async () => {
    const { seen } = mount('cpu.*');
    await act(async () => {});
    expect(subscribe).toHaveBeenCalledWith('cpu.*', expect.any(Function));
    act(() => { deliver(reading('cpu.b', 1)); deliver(reading('cpu.a', 1)); vi.advanceTimersByTime(1); });
    expect(seen.at(-1)!.map((r) => r.id)).toEqual(['cpu.a', 'cpu.b']);
  });

  it('drops a sensor that is missing from the newest frame', async () => {
    const { seen } = mount('cpu.*');
    await act(async () => {});
    act(() => { deliver(reading('cpu.a', 1)); deliver(reading('cpu.b', 1)); vi.advanceTimersByTime(1); });
    act(() => { deliver(reading('cpu.a', 2, 9)); vi.advanceTimersByTime(1); });
    expect(seen.at(-1)).toEqual([reading('cpu.a', 2, 9)]);
  });

  it('is empty with no pattern, and unsubscribes on unmount', async () => {
    const empty = mount('');
    expect(empty.seen.at(-1)).toEqual([]);
    expect(subscribe).not.toHaveBeenCalled();
    cleanup();
    const { unmount } = mount('gpu.*');
    await act(async () => {});
    unmount();
    expect(unsub).toHaveBeenCalled();
  });

  it('ignores malformed frames', async () => {
    const { seen } = mount('cpu.*');
    await act(async () => {});
    act(() => { deliver(null); deliver({ nope: 1 }); vi.advanceTimersByTime(1); });
    expect(seen.at(-1)).toEqual([]);
  });
});
