import { describe, expect, it } from 'vitest';
import {
  buildStackedLines, buildStripCells, MAX_NUMBER_CELLS, previewCell, sampleClock, stripSegment, subLabelFor, tracePoints, usesSubLabels,
} from './perfOverlayPreviewModel';
import { CATALOG } from './perfOverlayFixtures';
import type { PerfOverlayCatalogEntry } from '../../../api/perfOverlay';

const item = (id: string, show: 'number' | 'graph' | 'bar' = 'number', on = true) => ({ id, show, color: null, on });
const shape = (lines: ReturnType<typeof buildStackedLines>) => lines.map(l => [l.kind, l.labeled, l.cells.map(c => c.id)]);

const WIDE: PerfOverlayCatalogEntry[] = [
  ...CATALOG,
  { id: 'gpu.hotspot', group: 'gpu', modes: ['number'], available: true },
  { id: 'gpu.memtemp', group: 'gpu', modes: ['number'], available: true },
  { id: 'gpu.clock', group: 'gpu', modes: ['number'], available: true },
  { id: 'gpu.power', group: 'gpu', modes: ['number', 'graph'], available: true },
  { id: 'gpu.vram', group: 'gpu', modes: ['number', 'bar'], available: true },
  { id: 'cpu.cores', group: 'cpu', modes: ['bar'], available: true },
  { id: 'fps.avg', group: 'fps', modes: ['number'], available: true },
];

describe('buildStackedLines', () => {
  it('labels a block once, on its first line, and wraps number cells at the cap', () => {
    const ids = ['gpu.temp', 'gpu.hotspot', 'gpu.memtemp', 'gpu.clock', 'gpu.power'];
    const lines = buildStackedLines(ids.map(id => item(id)), WIDE);
    expect(MAX_NUMBER_CELLS).toBe(4);
    expect(shape(lines)).toEqual([
      ['numbers', true, ids.slice(0, 4)],
      ['numbers', false, ids.slice(4)],
    ]);
  });

  it('gives each bar and graph its own line with a sub-label, and keeps the block label once', () => {
    const lines = buildStackedLines(
      [item('gpu.load', 'bar'), item('gpu.temp'), item('gpu.clock'), item('gpu.vram', 'bar')], WIDE,
    );
    expect(shape(lines)).toEqual([
      ['bar', true, ['gpu.load']],
      ['numbers', false, ['gpu.temp', 'gpu.clock']],
      ['bar', false, ['gpu.vram']],
    ]);
    expect(lines.filter(l => l.subLabel).map(l => l.subLabel)).toEqual(['LOAD', 'VRAM']);
  });

  it('a number after a bar starts a new line instead of joining the bar', () => {
    const lines = buildStackedLines([item('gpu.load', 'bar'), item('gpu.temp')], WIDE);
    expect(lines.map(l => l.kind)).toEqual(['bar', 'numbers']);
  });

  it('draws the frame-time graph on its own line in the fps block, after the numbers, with no sub-label when no bar is shown', () => {
    const lines = buildStackedLines([item('fps'), item('fps.low1'), item('fps.avg'), item('frametime', 'graph')], WIDE);
    expect(shape(lines)).toEqual([
      ['numbers', true, ['fps', 'fps.low1', 'fps.avg']],
      ['graph', false, ['frametime']],
    ]);
    expect(lines[1]!.subLabel).toBeUndefined();
    expect(usesSubLabels([item('fps'), item('frametime', 'graph')])).toBe(false);
  });

  it('labels the frame-time graph FRAME once a bar is shown', () => {
    const lines = buildStackedLines([item('gpu.load', 'bar'), item('frametime', 'graph')], WIDE);
    expect(lines[1]!.subLabel).toBe('FRAME');
    expect(usesSubLabels([item('gpu.load', 'bar')])).toBe(true);
  });

  it('puts the clock on its own unlabeled line and relabels the block that follows it', () => {
    const lines = buildStackedLines([item('ram.used', 'bar'), item('system.time'), item('fps')], WIDE);
    expect(shape(lines)).toEqual([
      ['bar', true, ['ram.used']],
      ['time', false, ['system.time']],
      ['numbers', true, ['fps']],
    ]);
  });

  it('lists the cores bars on a line of their own', () => {
    const lines = buildStackedLines([item('cpu.load', 'bar'), item('cpu.cores', 'bar')], WIDE);
    expect(lines[1]).toMatchObject({ kind: 'bar', subLabel: 'CORES', labeled: false });
  });

  it('draws only the items that are on', () => {
    const lines = buildStackedLines([item('fps', 'number', false), item('gpu.load'), item('gpu.temp', 'number', false)], WIDE);
    expect(shape(lines)).toEqual([['numbers', true, ['gpu.load']]]);
    expect(buildStripCells([item('fps', 'number', false), item('gpu.load')], WIDE).map(c => c.id)).toEqual(['gpu.load']);
    expect(usesSubLabels([item('gpu.load', 'bar', false)])).toBe(false);
  });

  it('skips unknown ids and returns nothing for none', () => {
    expect(buildStackedLines([item('mystery')], CATALOG)).toEqual([]);
    expect(buildStackedLines([], CATALOG)).toEqual([]);
  });

  it('carries an item color and flags a hot sample', () => {
    const lines = buildStackedLines([{ id: 'gpu.temp', show: 'number', color: '#123456', on: true }], CATALOG);
    expect(lines[0]!.cells[0]).toMatchObject({ color: '#123456', hot: true });
  });
});

describe('strip', () => {
  it('keeps every item on one line with its group, and tags video memory as its own segment', () => {
    const cells = buildStripCells([item('fps'), item('gpu.load'), item('gpu.vram'), item('ram.used')], WIDE);
    expect(cells.map(c => c.group)).toEqual(['fps', 'gpu', 'gpu', 'memory']);
    expect(cells.map(stripSegment)).toEqual(['fps', 'gpu', 'vram', 'memory']);
  });

  it('skips unknown ids', () => {
    expect(buildStripCells([item('mystery')], CATALOG)).toEqual([]);
  });
});

describe('samples', () => {
  it('uses megabyte units, fps suffixes and hotspot and memory prefixes', () => {
    const cell = (id: string) => previewCell(item(id), 'x');
    expect(cell('ram.used').unit).toBe('MB');
    expect(cell('gpu.vram').unit).toBe('MB');
    expect(cell('fps.low1').unit).toBe('1%');
    expect(cell('fps.avg').unit).toBe('AVG');
    expect(cell('gpu.hotspot').prefix).toBe('HOT');
    expect(cell('gpu.memtemp').prefix).toBe('MEM');
    expect(cell('gpu.temp').prefix).toBe('');
  });

  it('formats the clock with the locale short time', () => {
    expect(previewCell(item('system.time'), 'system').value).toBe(sampleClock());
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
