import { describe, expect, it } from 'vitest';
import { metricHasData, monitoringViewerTabs } from './viewerTabs';
import { sampleMonitoring } from './sampleReport';

const keys = (m: ReturnType<typeof sampleMonitoring> | null) => monitoringViewerTabs(m).map(t => t.key);

describe('monitoringViewerTabs', () => {
  it('lists the Monitoring page tabs in its order, without the live-only Detailed tab', () => {
    expect(keys(sampleMonitoring())).toEqual(['cpu', 'gpu', 'memory', 'storage', 'network']);
  });

  it('carries the page tab definition, icon and label key', () => {
    const cpu = monitoringViewerTabs(sampleMonitoring())[0];
    expect(cpu.labelKey).toBe('monitoring.tab.cpu');
    expect(cpu.icon).toBeTruthy();
  });

  it('drops a tab whose series are absent or have no points', () => {
    const base = sampleMonitoring();
    const empty = base.tabs.memory!.map(s => ({ ...s, points: [] }));
    expect(keys({ ...base, tabs: { ...base.tabs, memory: empty, storage: undefined } })).toEqual(['cpu', 'gpu', 'network']);
  });

  it('offers nothing without monitoring history', () => {
    expect(keys(null)).toEqual([]);
  });
});

describe('metricHasData', () => {
  it('needs the GPU load series, not just its temperature', () => {
    const gpu = sampleMonitoring().tabs.gpu!;
    expect(metricHasData('gpu', gpu, '')).toBe(true);
    expect(metricHasData('gpu', gpu.filter(s => s.kind === 'gpu-temp'), '')).toBe(false);
  });

  it('counts either storage or network direction', () => {
    const m = sampleMonitoring();
    expect(metricHasData('storage', m.tabs.storage!.filter(s => s.id === 'disk-write'), '')).toBe(true);
    expect(metricHasData('network', m.tabs.network!.filter(s => s.id === 'net-in'), '')).toBe(true);
    expect(metricHasData('network', m.tabs.storage!, '')).toBe(false);
  });
});
