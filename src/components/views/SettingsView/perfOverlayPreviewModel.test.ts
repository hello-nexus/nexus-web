import { describe, expect, it } from 'vitest';
import {
  buildStackedLines, buildStripCells, MAX_NUMBER_CELLS, previewCell, sampleClock, subLabelFor, tracePoints, usesSubLabels,
  type SensorInfo,
} from './perfOverlayPreviewModel';
import { metricItem } from './perfOverlayFixtures';
import type { PerfOverlayItem } from '../../../api/perfOverlay';

const m = metricItem;
const shape = (lines: ReturnType<typeof buildStackedLines>) => lines.map(l => [l.kind, l.label, l.cells.map(c => c.id)]);

describe('buildStackedLines', () => {
  it('labels a block once, on its first line, and wraps number cells at the cap', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const lines = buildStackedLines(ids.map(id => m(id, 'gpu.temp', 'GPU')));
    expect(MAX_NUMBER_CELLS).toBe(4);
    expect(shape(lines)).toEqual([['numbers', 'GPU', ids.slice(0, 4)], ['numbers', '', ids.slice(4)]]);
  });

  it('starts a new block when the label changes, even for the same metric', () => {
    const lines = buildStackedLines([m('a', 'gpu.temp', 'GPU'), m('b', 'gpu.temp', 'HOT'), m('c', 'gpu.temp', 'HOT')]);
    expect(shape(lines)).toEqual([['numbers', 'GPU', ['a']], ['numbers', 'HOT', ['b', 'c']]]);
  });

  it('gives each bar and graph its own line with a sub-label, and keeps the block label once', () => {
    const lines = buildStackedLines([m('a', 'gpu.load', 'GPU', 'bar'), m('b', 'gpu.temp', 'GPU'), m('c', 'gpu.clock', 'GPU'), m('d', 'gpu.vram', 'GPU', 'bar')]);
    expect(shape(lines)).toEqual([['bar', 'GPU', ['a']], ['numbers', '', ['b', 'c']], ['bar', '', ['d']]]);
    expect(lines.filter(l => l.subLabel).map(l => l.subLabel)).toEqual(['LOAD', 'VRAM']);
  });

  it('a number after a bar starts a new line instead of joining the bar', () => {
    const lines = buildStackedLines([m('a', 'gpu.load', 'GPU', 'bar'), m('b', 'gpu.temp', 'GPU')]);
    expect(lines.map(l => l.kind)).toEqual(['bar', 'numbers']);
  });

  it('draws the frame-time graph on its own line, with no sub-label when no bar is shown', () => {
    const lines = buildStackedLines([m('a', 'fps', 'FPS'), m('b', 'fps.low1', 'FPS'), m('c', 'frametime', 'FPS', 'graph')]);
    expect(shape(lines)).toEqual([['numbers', 'FPS', ['a', 'b']], ['graph', '', ['c']]]);
    expect(lines[1]!.subLabel).toBeUndefined();
    expect(usesSubLabels([m('a', 'fps', 'FPS'), m('b', 'frametime', 'FPS', 'graph')])).toBe(false);
  });

  it('labels the frame-time graph FRAME once a bar is shown', () => {
    const lines = buildStackedLines([m('a', 'gpu.load', 'GPU', 'bar'), m('b', 'frametime', 'FPS', 'graph')]);
    expect(lines[1]!.subLabel).toBe('FRAME');
    expect(usesSubLabels([m('a', 'gpu.load', 'GPU', 'bar')])).toBe(true);
  });

  it('puts the clock on its own unlabeled line and relabels the block that follows it', () => {
    const lines = buildStackedLines([m('a', 'ram.used', 'RAM', 'bar'), m('b', 'system.time', 'TIME'), m('c', 'fps', 'FPS')]);
    expect(shape(lines)).toEqual([['bar', 'RAM', ['a']], ['time', '', ['b']], ['numbers', 'FPS', ['c']]]);
  });

  it('draws the cores bars on a line of their own, for either id', () => {
    for (const metric of ['cores', 'cpu.cores']) {
      const lines = buildStackedLines([m('a', 'cpu.load', 'CPU', 'bar'), m('b', metric, 'CPU', 'bar')]);
      expect(lines[1]).toMatchObject({ kind: 'bar', subLabel: 'CORES', label: '' });
      expect(lines[1]!.cells[0]!.cores.length).toBeGreaterThan(4);
    }
  });

  it('returns nothing for no items', () => {
    expect(buildStackedLines([])).toEqual([]);
  });

  it('carries an item color and flags a hot sample', () => {
    const lines = buildStackedLines([{ ...m('a', 'gpu.temp', 'GPU'), color: '#123456' }]);
    expect(lines[0]!.cells[0]).toMatchObject({ color: '#123456', hot: true });
  });
});

describe('sensor items', () => {
  const sensors: SensorInfo = new Map([['fan1', { type: 'Fan', unit: 'RPM' }], ['t1', { type: 'Temperature', unit: '°C' }]]);
  const sensorItem = (id: string, sensor: string, label: string, show: PerfOverlayItem['show'] = 'number'): PerfOverlayItem =>
    ({ id, label, sensor, show, color: null });

  it('draws a sensor with its unit and, as a bar or graph, its type tag', () => {
    const lines = buildStackedLines([sensorItem('a', 'fan1', 'FAN', 'graph'), sensorItem('b', 't1', 'TEMP', 'bar')], sensors);
    expect(lines[0]!.cells[0]!.unit).toBe('RPM');
    expect(lines.map(l => l.subLabel)).toEqual(['FAN', 'TEMP']);
  });

  it('draws a sensor bare while its details are unknown', () => {
    expect(previewCell(sensorItem('a', 'fan1', 'FAN')).unit).toBe('');
  });
});

describe('an item with both a metric and a sensor', () => {
  it('draws with the metric sample, as the overlay falls back to it, and ignores a null sensor', () => {
    const cell = previewCell({ ...m('a', 'gpu.fan', 'GPU'), sensor: 'x' });
    expect(cell.unit).toBe('RPM');
    expect(previewCell({ ...m('a', 'gpu.fan', 'GPU'), sensor: null }).unit).toBe('RPM');
  });
});

describe('strip', () => {
  it('keeps every item on one line, in order', () => {
    const cells = buildStripCells([m('a', 'fps', 'FPS'), m('b', 'gpu.load', 'GPU'), m('c', 'gpu.vram', 'VRAM')]);
    expect(cells.map(c => c.label)).toEqual(['FPS', 'GPU', 'VRAM']);
  });
});

describe('samples', () => {
  it('uses megabyte units, fps suffixes and hotspot and memory prefixes', () => {
    const cell = (metric: string) => previewCell(m('x', metric, 'X'));
    expect(cell('ram.used').unit).toBe('MB');
    expect(cell('gpu.vram').unit).toBe('MB');
    expect(cell('fps.low1').unit).toBe('1%');
    expect(cell('fps.avg').unit).toBe('AVG');
    expect(cell('gpu.hotspot').prefix).toBe('HOT');
    expect(cell('gpu.memtemp').prefix).toBe('MEM');
    expect(cell('gpu.temp').prefix).toBe('');
  });

  it('formats the clock with the locale short time', () => {
    expect(previewCell(m('x', 'system.time', 'TIME')).value).toBe(sampleClock());
    expect(sampleClock('en-US')).toMatch(/^2:32\sPM$/);
    expect(sampleClock('de-DE')).toBe('14:32');
  });
});

describe('subLabelFor', () => {
  it('falls back to the metric short name', () => {
    expect(subLabelFor('gpu.temp')).toBe('TEMP');
    expect(subLabelFor('ram.used')).toBe('USED');
  });
});

describe('tracePoints', () => {
  it('spreads points across the width, newest right', () => {
    expect(tracePoints([0, 1], 10, 20)).toBe('0.0,20.0 10.0,0.0');
    expect(tracePoints([0.5], 10, 20)).toBe('0.0,10.0');
  });
});
