// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { normalizePanelLayout } from './usePanelLayout';
import type { PanelLayout, PanelWidget } from '../types';
import { _resetMarketplaceRegistryForTests, _seedMarketplaceRegistryForTests, getMarketplaceListing } from '../../widgets/marketplaceRegistry';
import { lookupApp } from '../widgets/registry';
import { placementSizes } from './wingmanPlacement';

afterEach(() => _resetMarketplaceRegistryForTests());

const base = { version: '1.0.0', surfaces: ['dashboard'], capabilities: {}, source: 'local' };
const wingman = { ...base, id: 'local.wingman.old', name: 'Old', origin: 'wingman', sizes: ['1x1', '2x2', '4x2'], defaultSize: '1x1' };
const store = { ...base, id: 'com.example.store', name: 'Store', origin: 'marketplace', sizes: ['1x1', '2x2'] };

function layoutWith(widgets: PanelWidget[]): PanelLayout {
  return { layoutSchemaVersion: 2, surface: 'desktop', pages: [{ id: 'p1', widgets }] };
}

describe('a Wingman widget made when the single-cell size was allowed', () => {
  it('is never offered the single-cell size on the dashboard', () => {
    _seedMarketplaceRegistryForTests([wingman, store] as never);
    expect(lookupApp('app:local.wingman.old')?.meta.sizes).toEqual(['2x2', '4x2']);
    expect(lookupApp('app:com.example.store')?.meta.sizes).toEqual(['1x1', '2x2']);
  });

  it('keeps its placement but shows it at the nearest allowed size, and a Marketplace app stays single-cell', () => {
    _seedMarketplaceRegistryForTests([wingman, store] as never);
    const widgets: PanelWidget[] = [
      { id: 'a', type: 'app:local.wingman.old', size: '1x1', col: 0, row: 0 },
      { id: 'b', type: 'app:com.example.store', size: '1x1', col: 2, row: 0 },
    ];
    const result = normalizePanelLayout(layoutWith(widgets), 'desktop').pages[0].widgets;
    expect(result.map(w => [w.id, w.size])).toEqual([['a', '2x2'], ['b', '1x1']]);
  });

  it('is placed from the dashboard queue at an allowed size', () => {
    _seedMarketplaceRegistryForTests([wingman] as never);
    expect(placementSizes(getMarketplaceListing('local.wingman.old')!, undefined)).toEqual(['2x2', '4x2']);
  });
});
