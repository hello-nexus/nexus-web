import { describe, expect, it } from 'vitest';
import { flattenFrameForWorker, selectableSensors, TOP_PROCESSES } from '../sensorFlatten';
import type { MonitoringFrame } from '../../types/monitoringFrame';

const sensor = (id: string, type: string, name = id) => ({ id, name, type, value: 1, units: '', formatted: '1', parent: { id: 'p', name: 'p' } });

function frame(over: Partial<MonitoringFrame>): MonitoringFrame {
  return {
    cpu: null, gpu: null, memory: null, storage: null, motherboard: null,
    cpuModel: '', gpuModels: [], memoryTotal: '', motherboardModel: '', processes: null, network: null,
    ...over,
  };
}

describe('flattenFrameForWorker', () => {
  it('keeps fans under the family of the component that reports them, with type Fan', () => {
    const out = flattenFrameForWorker(frame({
      motherboard: { id: '/lpc/nct', name: 'Board', sensors: [sensor('/lpc/nct/fan/0', 'Fan', 'Fan #1')] },
      gpu: [{ id: '/gpu/0', name: 'GPU', sensors: [sensor('/gpu/0/fan/0', 'Fan', 'GPU Fan')] }],
    }));
    expect(out.map((r) => [r.id, r.type])).toEqual([['gpu.0.fan.0', 'Fan'], ['motherboard.lpc.nct.fan.0', 'Fan']]);
  });

  it('flattens each adapter to a down and an up rate in bytes per second, plus totals', () => {
    const out = flattenFrameForWorker(frame({
      network: { entries: [{ name: 'Ethernet 2', rateIn: 2048, rateOut: 10 }, { name: 'Wi-Fi', rateIn: 0, rateOut: 5 * 1024 * 1024 }] },
    }));
    const byId = Object.fromEntries(out.map((r) => [r.id, r]));
    expect(byId['network.ethernet-2.down']).toMatchObject({ value: 2048, units: 'B/s', formatted: '2.0 KB/s', parentName: 'Ethernet 2' });
    expect(byId['network.ethernet-2.up'].formatted).toBe('10 B/s');
    expect(byId['network.wi-fi.up'].formatted).toBe('5.0 MB/s');
    expect(byId['network.total.down'].value).toBe(2048);
    expect(byId['network.total.up'].value).toBe(10 + 5 * 1024 * 1024);
  });

  it('flattens the top processes by CPU, summed per name, ranked ids, with totals', () => {
    const procs = Array.from({ length: 14 }, (_, i) => ({ name: `p${i}`, cpuPercent: i, memoryMb: 100 }));
    procs.push({ name: 'p13', cpuPercent: 10, memoryMb: 2048 });
    const out = flattenFrameForWorker(frame({ processes: { processes: procs, totalCpu: 42, totalMemoryPercent: 61.234 } }));
    const byId = Object.fromEntries(out.map((r) => [r.id, r]));
    expect(out.filter((r) => /^process\.\d+\.cpu$/.test(r.id))).toHaveLength(TOP_PROCESSES);
    expect(byId['process.1.cpu']).toMatchObject({ parentName: 'p13', value: 23, formatted: '23.0%' });
    expect(byId['process.1.memory']).toMatchObject({ value: 2148, units: 'MB', formatted: '2.1 GB' });
    expect(byId['process.total.cpu'].value).toBe(42);
    expect(byId['process.total.memory'].formatted).toBe('61.2%');
  });

  it('emits no network or process readings when the frame has none', () => {
    expect(flattenFrameForWorker(frame({}))).toEqual([]);
  });
});

describe('selectableSensors', () => {
  const readings = flattenFrameForWorker(frame({
    cpu: { id: 'c', name: 'CPU', sensors: [sensor('/cpu/0/temp/0', 'Temperature'), sensor('/cpu/0/load/0', 'Load')] },
    network: { entries: [{ name: 'Wi-Fi', rateIn: 1, rateOut: 1 }] },
  }));

  it('returns only what a grant allows, sorted by id', () => {
    expect(selectableSensors(readings, undefined, ['cpu.*']).map((r) => r.id)).toEqual(['cpu.0.load.0', 'cpu.0.temp.0']);
  });

  it('applies the filter inside the grants', () => {
    expect(selectableSensors(readings, 'cpu.*.temp.*', ['cpu.*', 'network.*']).map((r) => r.id)).toEqual(['cpu.0.temp.0']);
    expect(selectableSensors(readings, 'network.*', ['cpu.*'])).toEqual([]);
  });

  it('returns nothing without a grant', () => {
    expect(selectableSensors(readings, undefined, [])).toEqual([]);
  });
});
