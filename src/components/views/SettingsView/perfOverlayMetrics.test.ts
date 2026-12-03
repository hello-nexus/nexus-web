import { describe, expect, it } from 'vitest';
import {
  applyPatchLocally, builtInFirst, nextAnchor, usesHorizontalOffset, differsFromPreset, groupCatalog, hexToRgba, modesFor, presetNameTaken,
  reorderItems, setItemColor, setItemMode, toggleItem,
} from './perfOverlayMetrics';
import { CATALOG, PRESETS, stateOf } from './perfOverlayFixtures';

const item = (id: string, show: 'number' | 'graph' | 'bar' = 'number', color: string | null = null) => ({ id, show, color });

describe('groupCatalog', () => {
  it('lists groups in display order and drops empty ones', () => {
    expect(groupCatalog(CATALOG).map(g => g.group)).toEqual(['fps', 'gpu', 'cpu', 'memory', 'system']);
    expect(groupCatalog(CATALOG.filter(e => e.group !== 'gpu')).map(g => g.group)).not.toContain('gpu');
  });

  it('appends a group the service adds later', () => {
    const groups = groupCatalog([...CATALOG, { id: 'net.down', group: 'network', modes: ['number'], available: true }]);
    expect(groups[groups.length - 1]!.group).toBe('network');
  });
});

describe('toggleItem', () => {
  it('adds a metric after its group with the first allowed mode', () => {
    const next = toggleItem([item('gpu.load'), item('cpu.load')], CATALOG, 'gpu.temp', true);
    expect(next.map(i => i.id)).toEqual(['gpu.load', 'gpu.temp', 'cpu.load']);
    expect(toggleItem([], CATALOG, 'frametime', true)[0]).toEqual(item('frametime', 'graph'));
  });

  it('appends when the group is not shown yet, ignores unknown ids and removes on off', () => {
    expect(toggleItem([item('gpu.load')], CATALOG, 'ram.used', true).map(i => i.id)).toEqual(['gpu.load', 'ram.used']);
    expect(toggleItem([item('gpu.load')], CATALOG, 'nope', true)).toHaveLength(1);
    expect(toggleItem([item('gpu.load'), item('cpu.load')], CATALOG, 'gpu.load', false).map(i => i.id)).toEqual(['cpu.load']);
  });

  it('does not duplicate a metric already on', () => {
    expect(toggleItem([item('gpu.load')], CATALOG, 'gpu.load', true)).toHaveLength(1);
  });
});

describe('item edits', () => {
  it('changes one item mode or color and leaves the rest', () => {
    const items = [item('gpu.load'), item('cpu.load')];
    expect(setItemMode(items, 'gpu.load', 'bar')).toEqual([item('gpu.load', 'bar'), item('cpu.load')]);
    expect(setItemColor(items, 'cpu.load', '#112233')[1]!.color).toBe('#112233');
  });

  it('reorders by id and keeps items the order omits at the end', () => {
    const items = [item('a'), item('b'), item('c')];
    expect(reorderItems(items, ['c', 'a', 'b']).map(i => i.id)).toEqual(['c', 'a', 'b']);
    expect(reorderItems(items, ['c', 'x']).map(i => i.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('modesFor', () => {
  it('offers only the allowed modes, and keeps a stored mode outside them selectable', () => {
    expect(modesFor(CATALOG[0], 'number')).toEqual(['number']);
    expect(modesFor(CATALOG[3], 'bar')).toEqual(['number', 'bar', 'graph']);
    expect(modesFor(CATALOG[0], 'bar')).toEqual(['number', 'bar']);
    expect(modesFor({ id: 'frametime', group: 'fps', modes: ['graph', 'number'], available: true }, 'graph')).toEqual(['number', 'graph']);
    expect(modesFor(undefined, 'graph')).toEqual(['graph']);
  });
});

describe('presets', () => {
  it('lists built-ins before saved presets', () => {
    expect(builtInFirst([PRESETS[5]!, PRESETS[0]!]).map(p => p.id)).toEqual(['fps', 'u-1']);
  });

  it('detects a difference in any covered field, including item color', () => {
    const cfg = PRESETS[3]!.config;
    expect(differsFromPreset(cfg, cfg)).toBe(false);
    expect(differsFromPreset({ ...cfg, outline: false }, cfg)).toBe(true);
    expect(differsFromPreset({ ...cfg, items: setItemColor(cfg.items, 'gpu.load', '#fff') }, cfg)).toBe(true);
  });

  it('checks names against saved ones and built-in names without case or edges', () => {
    expect(presetNameTaken(PRESETS, '  my STRIP ', [])).toBe(true);
    expect(presetNameTaken(PRESETS, 'my strip', [], 'u-1')).toBe(false);
    expect(presetNameTaken(PRESETS, 'Standard', ['standard'])).toBe(true);
    expect(presetNameTaken(PRESETS, '   ', [])).toBe(false);
  });
});

describe('applyPatchLocally', () => {
  it('applies a preset config and clears modified', () => {
    const next = applyPatchLocally(stateOf({ presetModified: true, scalePercent: 150 }), { preset: 'strip' });
    expect(next.layout).toBe('strip');
    expect(next.preset).toBe('strip');
    expect(next.presetModified).toBe(false);
    expect(next.scalePercent).toBe(150);
  });

  it('resets to the current preset', () => {
    const next = applyPatchLocally(stateOf({ presetModified: true, outline: false }), { resetPreset: true });
    expect(next.outline).toBe(true);
    expect(next.presetModified).toBe(false);
  });

  it('flags a covered edit as modified and a user-owned one as not', () => {
    expect(applyPatchLocally(stateOf(), { outline: false }).presetModified).toBe(true);
    expect(applyPatchLocally(stateOf(), { scalePercent: 120, corner: 'top-right' }).presetModified).toBe(false);
    expect(applyPatchLocally(stateOf({ presetModified: true }), { outline: true }).presetModified).toBe(false);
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
