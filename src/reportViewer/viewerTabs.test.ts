import { describe, expect, it } from 'vitest';
import { viewerTabs } from './viewerTabs';
import { sampleReport } from './sampleReport';

const keys = (tabs: ReturnType<typeof viewerTabs>) => tabs.map(t => t.key);

describe('viewerTabs', () => {
  it('builds Overview, CPU, GPU and Memory from a full report', () => {
    const tabs = viewerTabs(sampleReport());
    expect(keys(tabs)).toEqual(['overview', 'cpu', 'gpu', 'memory']);
    expect(tabs[0].charts.map(c => c.titleKey)).toEqual(['frames.reports.chart.fps', 'settings.perfOverlay.item.frametime']);
    expect(tabs[0].charts.every(c => c.height !== undefined)).toBe(true);
  });

  it('gives each device tab only its own series, GPU adding VRAM', () => {
    const tabs = viewerTabs(sampleReport());
    const ids = (key: string) => tabs.find(t => t.key === key)!.charts.flatMap(c => c.series.map(s => s.id));
    expect(ids('cpu')).toEqual(['cpu.load', 'cpu.temp', 'cpu.clock', 'cpu.power']);
    expect(ids('gpu')).toEqual(['gpu.load', 'gpu.temp', 'gpu.clock', 'gpu.power', 'gpu.vram']);
    expect(ids('memory')).toEqual(['ram.used', 'gpu.vram']);
  });

  it('hides tabs and charts with no data', () => {
    const base = sampleReport();
    const tabs = viewerTabs(sampleReport(120, { fps: base.series.fps, 'cpu.load': base.series['cpu.load'], 'cpu.temp': base.series['cpu.temp'].map(() => null) }));
    expect(keys(tabs)).toEqual(['overview', 'cpu']);
    expect(tabs[1].charts.map(c => c.titleKey)).toEqual(['frames.reports.chart.load']);
  });

  it('leaves only Overview for a report with just frame series', () => {
    const base = sampleReport();
    expect(keys(viewerTabs(sampleReport(120, { fps: base.series.fps, frametime: base.series.frametime })))).toEqual(['overview']);
  });
});
