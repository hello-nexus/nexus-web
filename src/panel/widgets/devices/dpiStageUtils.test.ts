import { describe, expect, it } from 'vitest';
import type { DpiStagesState } from '../../../api/openRgbDpiStages';
import { appendedStage, canAddStage, canRemoveStage, clampDpi, dpiStagesEditable, withoutStage, withStageColor, withStageDpi } from './dpiStageUtils';

const limits = { minDpi: 100, maxDpi: 18000, stepDpi: 50, maxStages: 3 };
const base = (over: Partial<DpiStagesState> = {}): DpiStagesState => ({
  deviceId: 'openrgb-s-1', editable: true, ...limits, currentStage: 0, custom: false,
  stages: [{ dpi: 1000, color: '#00ffff' }], defaults: [{ dpi: 1000, color: '#00ffff' }], ...over,
});

describe('dpiStagesEditable', () => {
  it('shows only for an editable answer with stages', () => {
    expect(dpiStagesEditable(base())).toBe(true);
    expect(dpiStagesEditable(base({ editable: false }))).toBe(false);
    expect(dpiStagesEditable(base({ stages: [] }))).toBe(false);
    expect(dpiStagesEditable(null)).toBe(false);
  });
});

describe('clampDpi', () => {
  it('snaps to the grid and the range', () => {
    expect(clampDpi(limits, 1020)).toBe(1000);
    expect(clampDpi(limits, 1030)).toBe(1050);
    expect(clampDpi(limits, 5)).toBe(100);
    expect(clampDpi(limits, 99999)).toBe(18000);
  });
});

describe('stage list edits', () => {
  const two = [{ dpi: 800, color: '#ff0000' }, { dpi: 1600, color: '#00ff00' }];
  it('enforces the add and remove limits', () => {
    expect(canAddStage(limits, two)).toBe(true);
    expect(canAddStage(limits, [...two, two[0]])).toBe(false);
    expect(canRemoveStage(two)).toBe(true);
    expect(canRemoveStage([two[0]])).toBe(false);
  });
  it('appends the next higher DPI in the previous color, clamped to the range', () => {
    expect(appendedStage(limits, two)[2]).toEqual({ dpi: 3200, color: '#00ff00' });
    expect(appendedStage(limits, [{ dpi: 17000, color: '#123456' }])[1].dpi).toBe(18000);
  });
  it('edits one stage without touching the rest', () => {
    expect(withStageDpi(two, 1, 2000)).toEqual([two[0], { dpi: 2000, color: '#00ff00' }]);
    expect(withStageColor(two, 0, '#ABCDEF')[0].color).toBe('#abcdef');
    expect(withoutStage(two, 0)).toEqual([two[1]]);
  });
});
