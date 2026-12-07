import { describe, expect, it } from 'vitest';
import type { PerfOverlaySources } from '../../../api/perfOverlay';
import { CATEGORY_LABEL_KEYS, DEVICE_OPTION_KEYS } from '../../../panel/widgets/monitoring/sensorPicker';
import { networkSensorOptions } from '../../../panel/widgets/monitoring/networkSensors';
import { bareSensorLabel } from '../../../panel/widgets/monitoring/sensorNames';
import { metricValue, overlayPickerSource, parseMetricValue, pickerStateFor, sensorOptionLabel } from './perfOverlaySensorMap';
import { metricItem, SOURCES } from './perfOverlayFixtures';
// A byte-identical copy of nexus-service's tests/Nexus.Service.Tests/Fixtures/perf-overlay-sources.json, which pins
// the service's GET /perf-overlay/sources output; update both together.
import serviceSources from './__fixtures__/perf-overlay-sources.json';

const name = (id: string, serviceName: string) => `${id}|${serviceName}`;
const fixture = serviceSources as PerfOverlaySources;

describe('metric values', () => {
  it('round-trips a metric and leaves a sensor id alone', () => {
    expect(parseMetricValue(metricValue('gpu.fan'))).toBe('gpu.fan');
    expect(parseMetricValue('gpu/0/fan/1')).toBeNull();
  });
});

describe('overlayPickerSource on the service fixture', () => {
  const source = overlayPickerSource(fixture, name);

  it('labels every hardware kind the service sends with a monitoring picker category', () => {
    for (const hardware of fixture.hardware) {
      expect(DEVICE_OPTION_KEYS).toContain(hardware.kind);
      expect(CATEGORY_LABEL_KEYS[hardware.kind as keyof typeof CATEGORY_LABEL_KEYS]).toBeTruthy();
    }
  });

  it('offers Quick first, then every hardware kind in the monitoring picker order', () => {
    expect(source.categories).toEqual([
      'quick', 'cpu', 'gpu', 'gpu2', 'igpu', 'memory', 'memoryModule', 'motherboard', 'storage', 'network',
      'battery', 'cooler', 'fanSensors', 'psu', 'embeddedController',
    ]);
  });

  it('puts every metric the service supplies under Quick, frame stats first', () => {
    const quick = source.optionsFor('quick');
    const supplied = [...fixture.frame, ...fixture.metrics].filter(m => m.available);
    expect(quick.map(o => o.value)).toEqual(supplied.map(m => metricValue(m.metric)));
    expect(quick[0]).toEqual({ value: 'm:fps', label: 'fps|FPS' });
  });

  it('lists every sensor the service lists, and nothing it leaves out', () => {
    const listed = source.categories.flatMap(c => source.optionsFor(c)).map(o => o.value).filter(v => parseMetricValue(v) === null);
    expect(listed.sort()).toEqual(fixture.hardware.flatMap(h => h.sensors.map(s => s.id)).sort());
  });

  it('gets no SMART drive from the service', () => {
    expect(fixture.hardware.filter(h => h.id.includes('smart/'))).toEqual([]);
  });

  it('names options as the monitoring picker does: bare name and type, drives by device, the network totals bare', () => {
    expect(source.optionsFor('gpu').map(o => o.label)).toContain('Core (Load)');
    expect(source.optionsFor('storage').map(o => o.label)).toEqual(['Windows (C:) Used Space', 'Games (/Volumes/Games) Used Space']);
    expect(source.optionsFor('network').map(o => [o.value, o.label])).toEqual([
      ['network-total', 'Total'], ['network-in', 'In'], ['network-out', 'Out'],
    ]);
    expect(source.optionsFor('network').map(o => o.label)).toEqual(networkSensorOptions().map(o => bareSensorLabel('network', o.label)));
  });
});

describe('overlayPickerSource', () => {
  it('leaves out a metric this PC cannot supply and offers nothing before the sources arrive', () => {
    expect(overlayPickerSource(SOURCES, name).optionsFor('quick').map(o => o.value)).not.toContain('m:cpu.power');
    expect(overlayPickerSource(null, name).categories).toEqual([]);
  });
});

describe('sensorOptionLabel', () => {
  it('names a sensor as the picker lists it, so a collapsed row reads the same', () => {
    expect(sensorOptionLabel(fixture, '/gpu-nvidia/0/load/0')).toBe('Core (Load)');
    expect(sensorOptionLabel(fixture, 'storage/games/used')).toBe('Games (/Volumes/Games) Used Space');
    expect(sensorOptionLabel(fixture, 'nope')).toBeNull();
    expect(sensorOptionLabel(null, '/gpu-nvidia/0/load/0')).toBeNull();
  });
});

describe('a hardware kind this build has no category for', () => {
  const withUnknown: PerfOverlaySources = {
    ...SOURCES,
    hardware: [...SOURCES.hardware, { id: 'x', name: 'Future thing', kind: 'hologram', group: 'HOLO', sensors: [{ id: 'x/1', name: 'Glow', type: 'Level', unit: '%', modes: ['number'] }] }],
  };

  it('is not offered, and a row pointed at it opens on Quick', () => {
    const source = overlayPickerSource(withUnknown, name);
    expect(source.categories).not.toContain('hologram');
    expect(source.optionsFor('hologram')).toEqual([]);
    expect(pickerStateFor({ id: 'r', label: 'X', sensor: 'x/1', show: 'number', color: null }, withUnknown)).toEqual({ category: 'quick', sensor: 'x/1' });
  });
});

describe('pickerStateFor', () => {
  it('opens a metric row on Quick at its metric, so a GPU temp row still lists every hardware sensor', () => {
    expect(pickerStateFor(metricItem('a', 'gpu.temp', 'GPU'), SOURCES)).toEqual({ category: 'quick', sensor: 'm:gpu.temp' });
  });

  it('opens a sensor row, with or without a metric fallback, on its hardware kind', () => {
    expect(pickerStateFor({ id: 's', label: 'FAN', sensor: 'mb/fan/3', show: 'number', color: null }, SOURCES)).toEqual({ category: 'motherboard', sensor: 'mb/fan/3' });
    expect(pickerStateFor({ ...metricItem('a', 'gpu.fan', 'GPU'), sensor: 'gpu/0/fan/1' }, SOURCES)).toEqual({ category: 'gpu', sensor: 'gpu/0/fan/1' });
  });
});

describe('battery sensor labels in the overlay picker', () => {
  const sources = {
    frame: [],
    metrics: [],
    hardware: [{
      kind: 'battery', name: 'Corsair Virtuoso SE',
      sensors: [
        { id: 'battery/peripheral/k/level', name: 'Level', type: 'Level', unit: '%', modes: [] },
        { id: '/battery/0/charge', name: 'Charge Level', type: 'Level', unit: '%', modes: [] },
      ],
    }],
  } as unknown as PerfOverlaySources;
  const t = (key: string) => `<${key}>`;

  it('names the device and translates a peripheral sensor, and leaves a laptop battery bare', () => {
    const labels = overlayPickerSource(sources, name, t).optionsFor('battery').map(o => o.label);
    expect(labels).toEqual(['Corsair Virtuoso SE: <monitoring.battery.name.level> (<monitoring.sensorType.level>)', 'Charge Level (<monitoring.sensorType.level>)']);
    expect(sensorOptionLabel(sources, 'battery/peripheral/k/level', t)).toBe('Corsair Virtuoso SE: <monitoring.battery.name.level> (<monitoring.sensorType.level>)');
  });
});
