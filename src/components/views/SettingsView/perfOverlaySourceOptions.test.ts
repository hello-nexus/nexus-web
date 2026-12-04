import { describe, expect, it } from 'vitest';
import { itemSourceValue, metricValue, parseSourceValue, sensorValue, sourceOptions } from './perfOverlaySourceOptions';
import { metricItem, SOURCES } from './perfOverlayFixtures';

const SENSOR_COUNT = SOURCES.hardware.reduce((n, h) => n + h.sensors.length, 0);

const labels = {
  auto: (name: string | null) => (name ? `Auto (${name})` : 'Auto'),
  metricName: (id: string, serviceName: string) => `metric ${id} ${serviceName}`,
  metricsHeader: 'Metrics',
};

describe('source values', () => {
  it('round-trips a metric and a sensor and refuses a header', () => {
    expect(parseSourceValue(metricValue('gpu.fan'))).toEqual({ metric: 'gpu.fan' });
    expect(parseSourceValue(sensorValue('gpu/0/fan/1'))).toEqual({ sensor: 'gpu/0/fan/1' });
    expect(parseSourceValue('h:NVIDIA')).toBeNull();
    expect(parseSourceValue('')).toBeNull();
  });

  it('names the value an item holds', () => {
    expect(itemSourceValue(metricItem('a', 'gpu.fan', 'GPU'))).toBe('m:gpu.fan');
    expect(itemSourceValue({ id: 'a', label: 'FAN', sensor: 'x/1', show: 'number', color: null })).toBe('s:x/1');
  });
});

describe('sourceOptions', () => {
  it('offers Auto with what a metric resolves to, then only the sensors of its kind', () => {
    const options = sourceOptions(metricItem('a', 'gpu.fan', 'GPU'), SOURCES, labels);
    expect(options[0]).toEqual({ value: 'm:gpu.fan', label: 'Auto (GPU Fan 1)' });
    const sensors = options.filter(o => !o.header && o.value.startsWith('s:')).map(o => o.label);
    expect(sensors).toEqual(['GPU Fan 1', 'GPU Fan 2', 'System Fan 3']);
  });

  it('groups sensors under their hardware with header rows', () => {
    const options = sourceOptions(metricItem('a', 'gpu.fan', 'GPU'), SOURCES, labels);
    expect(options.filter(o => o.header).map(o => o.label)).toEqual(['NVIDIA RTX', 'Z790 Board']);
  });

  it('plain Auto when the service has no name for it yet', () => {
    expect(sourceOptions(metricItem('a', 'cpu.power', 'CPU'), SOURCES, labels)[0]!.label).toBe('Auto');
  });

  it('offers every sensor for a sensor item and any metric with no sensor kind', () => {
    const sensorItem = { id: 'a', label: 'FAN', sensor: 'gpu/0/fan/1', show: 'number' as const, color: null };
    expect(sourceOptions(sensorItem, SOURCES, labels).filter(o => !o.header)).toHaveLength(SENSOR_COUNT);
    expect(sourceOptions(metricItem('a', 'fps', 'FPS'), SOURCES, labels).filter(o => !o.header)).toHaveLength(SENSOR_COUNT + 1);
  });

  it('lists the metrics first, then every sensor, for a new row', () => {
    const options = sourceOptions(null, SOURCES, labels);
    expect(options[0]).toMatchObject({ header: true, label: 'Metrics' });
    expect(options.filter(o => o.value.startsWith('m:'))).toHaveLength(SOURCES.frame.length + SOURCES.metrics.length);
    expect(options.filter(o => o.value.startsWith('s:'))).toHaveLength(SENSOR_COUNT);
    expect(options.find(o => o.value === 'm:gpu.load')!.label).toBe('metric gpu.load gpu.load');
  });

  it('offers nothing before the sources arrive', () => {
    expect(sourceOptions(null, null, labels)).toEqual([]);
  });
});
