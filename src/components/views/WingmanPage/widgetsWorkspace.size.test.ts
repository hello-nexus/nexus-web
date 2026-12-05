import { describe, expect, it } from 'vitest';
import type { PanelLayout } from '../../../panel/types';
import { placedSizeOf, previewSize, previewSizes } from './widgetsWorkspace';

const layout = (widgets: Array<{ type: string; size: string }>) => ({ pages: [{ widgets: [] }, { widgets }] }) as unknown as PanelLayout;

describe('placedSizeOf', () => {
  it('finds the widget on any page of the layout', () => {
    expect(placedSizeOf(layout([{ type: 'app:local.wingman.a', size: '4x2' }]), 'local.wingman.a')).toBe('4x2');
  });
  it('is null when the widget is not placed or there is no layout', () => {
    expect(placedSizeOf(layout([{ type: 'app:local.wingman.b', size: '4x2' }]), 'local.wingman.a')).toBeNull();
    expect(placedSizeOf(null, 'local.wingman.a')).toBeNull();
  });
});

describe('previewSizes', () => {
  it('drops sizes the Wingman policy does not allow, keeping declared order', () => {
    expect(previewSizes({ sizes: ['4x2', '1x1', '2x2'] })).toEqual(['4x2', '2x2']);
  });
  it('falls back to the smallest policy size when nothing declared is allowed', () => {
    expect(previewSizes({ sizes: ['1x1'] })).toEqual(['2x2']);
    expect(previewSizes({ sizes: [] })).toEqual(['2x2']);
  });
});

describe('previewSize', () => {
  const w = { sizes: ['2x2', '4x2', '4x4'], defaultSize: '4x2' };
  it('prefers the pick, then the placement, then the default', () => {
    expect(previewSize(w, '4x4', '2x2')).toBe('2x2');
    expect(previewSize(w, '4x4', null)).toBe('4x4');
    expect(previewSize(w, null, null)).toBe('4x2');
  });
  it('ignores a pick or placement the widget does not offer, and a default it does not offer', () => {
    expect(previewSize(w, '1x1', '1x1')).toBe('4x2');
    expect(previewSize({ sizes: ['1x1', '2x2', '4x2'], defaultSize: '1x1' }, null, null)).toBe('2x2');
  });
});
