import { describe, expect, it } from 'vitest';
import {
  applyPatchLocally, builtInFirst, nextAnchor, usesHorizontalOffset, differsFromPreset, fullItemsFromPreset, shownItems, hexToRgba, modesFor, presetNameTaken,
  reorderItems, setItemColor, setItemMode, toggleItem,
} from './perfOverlayMetrics';
import { CATALOG, PRESETS, stateOf } from './perfOverlayFixtures';

const item = (id: string, show: 'number' | 'graph' | 'bar' = 'number', color: string | null = null, on = true) => ({ id, show, color, on });

describe('toggleItem', () => {
  it('flips one item on or off in place, keeping the list whole and in order', () => {
    const items = [item('a', 'number', null, false), item('b'), item('c')];
    expect(toggleItem(items, 'a', true).map(i => [i.id, i.on])).toEqual([['a', true], ['b', true], ['c', true]]);
    expect(toggleItem(items, 'b', false).map(i => [i.id, i.on])).toEqual([['a', false], ['b', false], ['c', true]]);
    expect(toggleItem(items, 'nope', true)).toEqual(items);
  });

  it('shownItems keeps only the on items', () => {
    expect(shownItems([item('a', 'number', null, false), item('b')]).map(i => i.id)).toEqual(['b']);
  });
});

describe('fullItemsFromPreset', () => {
  it('lists the preset items on in its order, then every other catalog item off in catalog order', () => {
    const full = fullItemsFromPreset([item('gpu.temp'), item('fps')], CATALOG);
    expect(full.map(i => i.id).slice(0, 2)).toEqual(['gpu.temp', 'fps']);
    expect(full.filter(i => i.on).map(i => i.id)).toEqual(['gpu.temp', 'fps']);
    expect(full).toHaveLength(CATALOG.length);
    const rest = full.slice(2).map(i => i.id);
    expect(rest).toEqual(CATALOG.map(e => e.id).filter(id => id !== 'gpu.temp' && id !== 'fps'));
    expect(full.slice(2).every(i => !i.on)).toBe(true);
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
    // Reordering or editing an item that is off is no edit.
    const withOff = { ...cfg, items: [...cfg.items, item('fps', 'number', null, false), item('gpu.fan', 'number', null, false)] };
    const reordered = { ...cfg, items: [...cfg.items, item('gpu.fan', 'number', null, false), item('fps', 'number', null, false)] };
    expect(differsFromPreset(reordered, withOff)).toBe(false);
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

  it('applies a preset as its on items first and every other catalog item off', () => {
    const next = applyPatchLocally(stateOf({ preset: 'standard' }), { preset: 'fps' });
    expect(next.items.filter(i => i.on).map(i => i.id)).toEqual(['fps']);
    expect(next.items).toHaveLength(CATALOG.length);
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
