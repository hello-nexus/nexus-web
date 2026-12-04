import { describe, expect, it } from 'vitest';
import { metricOptions, metricValue, parseMetricValue } from './perfOverlaySourceOptions';
import { SOURCES } from './perfOverlayFixtures';

const labels = { metricName: (id: string, serviceName: string) => `metric ${id} ${serviceName}` };

describe('metric values', () => {
  it('round-trips a metric and refuses anything else', () => {
    expect(parseMetricValue(metricValue('gpu.fan'))).toBe('gpu.fan');
    expect(parseMetricValue('')).toBeNull();
    expect(parseMetricValue('s:gpu/0/fan/1')).toBeNull();
  });
});

describe('metricOptions', () => {
  it('lists the frame stats first, then the hardware metrics, named by the web or else the service', () => {
    const options = metricOptions(SOURCES, labels);
    expect(options).toHaveLength(SOURCES.frame.length + SOURCES.metrics.length);
    expect(options[0]).toEqual({ value: 'm:fps', label: 'metric fps fps' });
    expect(options.at(-1)!.value).toBe(`m:${SOURCES.metrics.at(-1)!.metric}`);
  });

  it('offers nothing before the sources arrive', () => {
    expect(metricOptions(null, labels)).toEqual([]);
  });
});
