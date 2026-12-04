import { describe, expect, it } from 'vitest';
import {
  allowedModes, applyPatchLocally, builtInFirst, clampLabel, defaultMetricLabel, defaultSensorLabel, hexToRgba,
  matchingSensorTypes, newItemId, nextAnchor, presetNameTaken, removeItem, reorderItems, sensorTypeTag, setItemColor,
  setItemMode, sourceMissing, updateItem, usesHorizontalOffset,
} from './perfOverlayMetrics';
import { metricItem, PRESETS, SOURCES, stateOf } from './perfOverlayFixtures';

const items = [metricItem('a', 'gpu.load', 'GPU'), metricItem('b', 'gpu.temp', 'GPU'), metricItem('c', 'cpu.load', 'CPU')];

describe('item edits', () => {
  it('changes one item and leaves the rest', () => {
    expect(setItemMode(items, 'a', 'bar')[0]!.show).toBe('bar');
    expect(setItemColor(items, 'c', '#112233')[2]!.color).toBe('#112233');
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
    const metric = (group: string) => ({ id: 'x', group, modes: ['number' as const], available: true });
    expect(defaultMetricLabel(metric('gpu'))).toBe('GPU');
    expect(defaultMetricLabel(metric('memory'))).toBe('RAM');
    expect(defaultMetricLabel(metric('fps'))).toBe('FPS');
    expect(defaultMetricLabel(metric('weird'))).toBe('WEIRD');
  });

  it('starts a sensor with its hardware short group, else the hardware name uppercased and capped', () => {
    const sensor = (hardwareType: string, hardware: string) => ({ id: 's', name: 'n', type: 'Fan', hardware, hardwareType, unit: '', modes: ['number' as const] });
    expect(defaultSensorLabel(sensor('gpu', 'NVIDIA RTX'))).toBe('GPU');
    expect(defaultSensorLabel(sensor('Motherboard', 'Z790 Board'))).toBe('MB');
    expect(defaultSensorLabel(sensor('storage', 'NVMe SSD'))).toBe('DISK');
    expect(defaultSensorLabel(sensor('network', 'Ethernet'))).toBe('NET');
    expect(defaultSensorLabel(sensor('controller', 'Fan Controller'))).toBe('FAN CO');
  });

  it('tags a sensor bar or graph by its type', () => {
    expect(sensorTypeTag('Temperature')).toBe('TEMP');
    expect(sensorTypeTag('Control')).toBe('LOAD');
    expect(sensorTypeTag('Clock')).toBe('CLK');
    expect(sensorTypeTag('Throughput')).toBe('THROUG');
  });
});

describe('sources', () => {
  it('lists the sensor kinds an auto metric can be pointed at', () => {
    expect(matchingSensorTypes('gpu.fan')).toEqual(['fan']);
    expect(matchingSensorTypes('fps')).toBeNull();
  });

  it('offers the modes of the source, in a fixed order, keeping a stored mode that fell outside them', () => {
    expect(allowedModes(metricItem('a', 'frametime', 'FPS', 'graph'), SOURCES)).toEqual(['number', 'graph']);
    expect(allowedModes(metricItem('a', 'gpu.load', 'GPU'), SOURCES)).toEqual(['number', 'bar', 'graph']);
    expect(allowedModes(metricItem('a', 'gpu.fan', 'GPU', 'bar'), SOURCES)).toEqual(['number', 'bar']);
    expect(allowedModes({ id: 's', label: 'FAN', sensor: 'gpu/0/fan/1', show: 'graph', color: null }, SOURCES)).toEqual(['number', 'graph']);
  });

  it('knows only what the item carries until the sources arrive', () => {
    expect(allowedModes(metricItem('a', 'gpu.load', 'GPU', 'bar'), null)).toEqual(['bar']);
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
    const next = applyPatchLocally(stateOf({ preset: 'u-1' }), { plate: true });
    expect(next.presets.find(p => p.id === 'u-1')!.config.plate).toBe(true);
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

describe('anchor picker', () => {
  it('moves across the grid and stays at an edge', () => {
    expect(nextAnchor('top-left', 'ArrowRight')).toBe('top-center');
    expect(nextAnchor('top-right', 'ArrowRight')).toBe('top-right');
    expect(nextAnchor('top-center', 'ArrowDown')).toBe('bottom-center');
    expect(nextAnchor('bottom-left', 'ArrowUp')).toBe('top-left');
    expect(nextAnchor('top-left', 'ArrowUp')).toBe('top-left');
    expect(nextAnchor('top-left', 'Enter')).toBeNull();
  });

  it('ignores the horizontal offset only for a centered anchor', () => {
    expect(usesHorizontalOffset('top-center')).toBe(false);
    expect(usesHorizontalOffset('bottom-center')).toBe(false);
    expect(usesHorizontalOffset('top-left')).toBe(true);
  });
});
