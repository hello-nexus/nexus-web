import { describe, expect, it } from 'vitest';
import {
  allowedModes, applyPatchLocally, builtInFirst, clampLabel, defaultMetricLabel, defaultSensorLabel, hexToRgba,
  matchingSensorTypes, newItemId, presetNameTaken, removeItem, reorderItems, sensorOf, sensorTypeTag, sourceMissing, updateItem, usesHorizontalOffset,
} from './perfOverlayMetrics';
import { metricItem, PRESETS, SOURCES, stateOf } from './perfOverlayFixtures';

const items = [metricItem('a', 'gpu.load', 'GPU'), metricItem('b', 'gpu.temp', 'GPU'), metricItem('c', 'cpu.load', 'CPU')];

describe('item edits', () => {
  it('changes one item and leaves the rest', () => {
    expect(updateItem(items, 'b', { label: 'TEMP' }).map(i => i.label)).toEqual(['GPU', 'TEMP', 'CPU']);
  });

  it('removes an item', () => {
    expect(removeItem(items, 'b').map(i => i.id)).toEqual(['a', 'c']);
  });

  it('reorders by id and keeps items the order omits at the end', () => {
    expect(reorderItems(items, ['c', 'a', 'b']).map(i => i.id)).toEqual(['c', 'a', 'b']);
    expect(reorderItems(items, ['c', 'x']).map(i => i.id)).toEqual(['c', 'a', 'b']);
  });

  it('makes a row id that no row has', () => {
    expect(newItemId([])).toBe('i1');
    expect(newItemId(['i1', 'i2'])).toBe('i3');
    expect(newItemId(['i2'])).toBe('i3');
  });
});

describe('labels', () => {
  it('trims and caps a label at six characters', () => {
    expect(clampLabel('  GPU  ')).toBe('GPU');
    expect(clampLabel('ABCDEFGH')).toBe('ABCDEF');
    expect(clampLabel('   ')).toBe('');
  });

  it('starts a metric with its group label', () => {
    const metric = (group: string) => ({ metric: 'x', name: 'x', unit: '', group, modes: ['number' as const], available: true });
    expect(defaultMetricLabel(metric('gpu'))).toBe('GPU');
    expect(defaultMetricLabel(metric('memory'))).toBe('RAM');
    expect(defaultMetricLabel(metric('fps'))).toBe('FPS');
    expect(defaultMetricLabel(metric('weird'))).toBe('WEIRD');
  });

  it('starts a sensor with the group the service names for its hardware, capped at six characters', () => {
    expect(defaultSensorLabel({ group: 'GPU' })).toBe('GPU');
    expect(defaultSensorLabel({ group: 'MB' })).toBe('MB');
    expect(defaultSensorLabel({ group: 'Fan Controller' })).toBe('Fan Co');
  });

  it('tags a sensor bar or graph exactly as the service does', () => {
    const table: Record<string, string> = {
      Temperature: 'TEMP', Load: 'LOAD', Control: 'CTRL', Level: 'LVL', Clock: 'CLK', Power: 'PWR', Fan: 'FAN', Voltage: 'VOLT',
      Data: 'DATA', SmallData: 'DATA', Throughput: 'RATE', Flow: 'FLOW', Frequency: 'FREQ',
    };
    for (const [type, tag] of Object.entries(table)) expect(sensorTypeTag(type)).toBe(tag);
    expect(sensorTypeTag('Humidity')).toBe('HUMI');
    expect(sensorTypeTag('rpm')).toBe('RPM');
  });
});

describe('sources', () => {
  it('lists the sensor kinds an auto metric can be pointed at', () => {
    expect(matchingSensorTypes('gpu.fan')).toEqual(['Fan']);
    expect(matchingSensorTypes('fps')).toBeNull();
  });

  it('offers the modes of the source, in a fixed order, keeping a stored mode that fell outside them', () => {
    expect(allowedModes(metricItem('a', 'frametime', 'FPS', 'graph'), SOURCES)).toEqual(['number', 'graph']);
    expect(allowedModes(metricItem('a', 'gpu.load', 'GPU'), SOURCES)).toEqual(['number', 'bar', 'graph']);
    expect(allowedModes(metricItem('a', 'gpu.fan', 'GPU', 'bar'), SOURCES)).toEqual(['number', 'bar']);
    expect(allowedModes({ id: 's', label: 'FAN', sensor: 'gpu/0/fan/1', show: 'graph', color: null }, SOURCES)).toEqual(['number', 'graph']);
  });

  it('takes the modes of the sensor when it overrides the metric, and of the metric when the override is null', () => {
    const both = { ...metricItem('a', 'gpu.fan', 'GPU'), sensor: 'gpu/0/fan/1' };
    expect(allowedModes(both, SOURCES)).toEqual(['number', 'graph']);
    expect(allowedModes({ ...both, sensor: null }, SOURCES)).toEqual(['number']);
  });

  it('reads a null or empty sensor as no override', () => {
    expect(sensorOf({ sensor: null })).toBeNull();
    expect(sensorOf({ sensor: '' })).toBeNull();
    expect(sensorOf({})).toBeNull();
    expect(sensorOf({ sensor: 'x' })).toBe('x');
  });

  it('knows only what the item carries until the sources arrive', () => {
    expect(allowedModes(metricItem('a', 'gpu.load', 'GPU', 'bar'), null)).toEqual(['bar']);
  });

  it('judges a row with both by its sensor', () => {
    expect(sourceMissing({ ...metricItem('a', 'cpu.load', 'CPU'), sensor: 'gone' }, SOURCES)).toBe(true);
    expect(sourceMissing({ ...metricItem('a', 'cpu.power', 'CPU'), sensor: 'gpu/0/fan/1' }, SOURCES)).toBe(false);
    expect(sourceMissing({ ...metricItem('a', 'cpu.power', 'CPU'), sensor: null }, SOURCES)).toBe(true);
  });

  it('finds a source missing when its metric has no reading or its sensor id is gone', () => {
    expect(sourceMissing(metricItem('a', 'cpu.power', 'CPU'), SOURCES)).toBe(true);
    expect(sourceMissing(metricItem('a', 'cpu.load', 'CPU'), SOURCES)).toBe(false);
    expect(sourceMissing({ id: 's', label: 'FAN', sensor: 'gone', show: 'number', color: null }, SOURCES)).toBe(true);
    expect(sourceMissing({ id: 's', label: 'FAN', sensor: 'gpu/0/fan/1', show: 'number', color: null }, SOURCES)).toBe(false);
    expect(sourceMissing(metricItem('a', 'cpu.power', 'CPU'), null)).toBe(false);
  });
});

describe('presets', () => {
  it('lists built-ins before saved presets', () => {
    expect(builtInFirst([PRESETS[5]!, PRESETS[0]!]).map(p => p.id)).toEqual(['fps', 'u-1']);
  });

  it('checks a name against the names other presets show, without case or edges', () => {
    const shown = ['Standard', 'My strip'];
    expect(presetNameTaken(shown, '  my STRIP ')).toBe(true);
    expect(presetNameTaken(shown, 'standard')).toBe(true);
    expect(presetNameTaken(shown, 'Other')).toBe(false);
    expect(presetNameTaken(shown, '   ')).toBe(false);
  });
});

describe('applyPatchLocally', () => {
  it('applies a preset config and keeps the user-owned fields', () => {
    const next = applyPatchLocally(stateOf({ scalePercent: 150 }), { preset: 'strip' });
    expect(next.layout).toBe('strip');
    expect(next.preset).toBe('strip');
    expect(next.scalePercent).toBe(150);
  });

  it('applies a preset with its own items, copied', () => {
    const next = applyPatchLocally(stateOf(), { preset: 'fps' });
    expect(next.items.map(i => i.metric)).toEqual(['fps']);
    expect(next.items[0]).not.toBe(PRESETS[0]!.config.items[0]);
  });

  it('puts a look edit into the selected preset and marks only the look resettable', () => {
    const next = applyPatchLocally(stateOf(), { outline: false });
    expect(next.presets.find(p => p.id === 'standard')!.config.outline).toBe(false);
    expect(next.presets.find(p => p.id === 'fps')!.config.outline).toBe(true);
    expect(next.resettable).toEqual({ data: false, look: true, position: false });
  });

  it('marks the items resettable on an item edit and the position on a position edit', () => {
    expect(applyPatchLocally(stateOf(), { items: [] }).resettable.data).toBe(true);
    const moved = applyPatchLocally(stateOf(), { corner: 'top-right' });
    expect(moved.resettable).toEqual({ data: false, look: false, position: true });
  });

  it('puts an edit into a selected saved preset too', () => {
    const next = applyPatchLocally(stateOf({ preset: 'u-1' }), { plateOpacity: 40 });
    expect(next.presets.find(p => p.id === 'u-1')!.config.plateOpacity).toBe(40);
  });

  it('leaves presets alone for a user-owned field', () => {
    const state = stateOf();
    expect(applyPatchLocally(state, { scalePercent: 120, corner: 'top-right' }).presets).toBe(state.presets);
  });
});

describe('hexToRgba', () => {
  it('converts and clamps, falling back to black on a bad value', () => {
    expect(hexToRgba('#FF8000', 50)).toBe('rgba(255, 128, 0, 0.5)');
    expect(hexToRgba('#000000', 250)).toBe('rgba(0, 0, 0, 1)');
    expect(hexToRgba('nope', 40)).toBe('rgba(0, 0, 0, 0.4)');
  });
});

describe('horizontal offset', () => {
  it('is ignored only for a centered anchor', () => {
    expect(usesHorizontalOffset('top-center')).toBe(false);
    expect(usesHorizontalOffset('bottom-center')).toBe(false);
    expect(usesHorizontalOffset('top-left')).toBe(true);
  });
});
