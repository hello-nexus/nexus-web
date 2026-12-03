import { describe, expect, it } from 'vitest';
import { buildPreviewRows, tracePoints } from './perfOverlayPreviewModel';
import { CATALOG } from './perfOverlayFixtures';

const item = (id: string, show: 'number' | 'graph' | 'bar' = 'number') => ({ id, show, color: null });

describe('buildPreviewRows', () => {
  it('stacked: neighbours of a group share a row and a graph takes its own', () => {
    const rows = buildPreviewRows(
      [item('fps'), item('fps.low1'), item('frametime', 'graph'), item('gpu.load'), item('gpu.temp'), item('cpu.load', 'bar')],
      CATALOG, 'stacked',
    );
    expect(rows.map(r => [r.group, r.cells.map(c => c.id)])).toEqual([
      ['fps', ['fps', 'fps.low1']],
      ['fps', ['frametime']],
      ['gpu', ['gpu.load', 'gpu.temp']],
      ['cpu', ['cpu.load']],
    ]);
  });

  it('stacked: a metric after a graph of the same group starts a new row', () => {
    const rows = buildPreviewRows([item('frametime', 'graph'), item('fps')], CATALOG, 'stacked');
    expect(rows).toHaveLength(2);
  });

  it('strip: one row holding every item, with each cell keeping its group', () => {
    const rows = buildPreviewRows([item('fps'), item('gpu.load'), item('ram.used')], CATALOG, 'strip');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.cells.map(c => c.group)).toEqual(['fps', 'gpu', 'memory']);
  });

  it('skips ids the catalog does not know and returns no rows for none', () => {
    expect(buildPreviewRows([item('mystery')], CATALOG, 'stacked')).toEqual([]);
    expect(buildPreviewRows([], CATALOG, 'strip')).toEqual([]);
  });

  it('carries an item color and flags a hot sample', () => {
    const rows = buildPreviewRows([{ id: 'gpu.temp', show: 'number', color: '#123456' }], CATALOG, 'stacked');
    expect(rows[0]!.cells[0]).toMatchObject({ color: '#123456', hot: true });
  });
});

describe('tracePoints', () => {
  it('spreads points across the width, newest right', () => {
    expect(tracePoints([0, 1], 10, 20)).toBe('0.0,20.0 10.0,0.0');
    expect(tracePoints([0.5], 10, 20)).toBe('0.0,10.0');
  });
});
