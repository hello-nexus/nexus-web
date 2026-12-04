// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { normalizePanelLayout } from './usePanelLayout';
import type { PanelLayout, PanelSurface, PanelWidget } from '../types';
import { _resetMarketplaceRegistryForTests, _seedMarketplaceRegistryForTests, isOffMarketplaceType } from '../../widgets/marketplaceRegistry';
import { sanitizePinnedTail, sanitizeRecents } from '../../app/sidebarAppKeys';
import { lookupApp } from '../widgets/registry';

const OFF_ID = 'com.example.sideloaded';
const OFF_TYPE = `app:${OFF_ID}`;

afterEach(() => _resetMarketplaceRegistryForTests());

function layoutWith(widgets: PanelWidget[]): PanelLayout {
  return { layoutSchemaVersion: 2, surface: 'y70', pages: [{ id: 'p1', widgets }] };
}

describe('an app that is on disk but not running', () => {
  const sizes = ['1x1', '2x2', '4x2', '4x4'] as const;

  it.each<PanelSurface>(['desktop', 'y70', 'phone'])('round-trips its placement unchanged on %s', surface => {
    _seedMarketplaceRegistryForTests([], [{ id: OFF_ID, name: 'Sideloaded', version: '1.0.0', source: 'local', reason: 'developer_mode_off' }]);
    const widgets: PanelWidget[] = sizes.map((size, i) => ({
      id: `w${i}`, type: OFF_TYPE, size, col: i, row: i, config: { note: 'kept', n: 3 },
    }));
    const stored = layoutWith(widgets);
    const result = normalizePanelLayout(stored, surface);
    expect(result.pages[0].widgets).toEqual(widgets);
  });

  it('keeps an app the service does not know at all, and survives a second pass', () => {
    _seedMarketplaceRegistryForTests([], [{ id: OFF_ID, name: 'Sideloaded', version: '1.0.0', source: 'local', reason: 'developer_mode_off' }]);
    const widgets: PanelWidget[] = [
      { id: 'off', type: OFF_TYPE, size: '2x2', col: 0, row: 0 },
      { id: 'gone', type: 'app:com.example.unknown', size: '4x2', col: 2, row: 0, config: { a: 1 } },
    ];
    const once = normalizePanelLayout(layoutWith(widgets), 'y70');
    expect(once.pages[0].widgets).toEqual(widgets);
    expect(normalizePanelLayout(once, 'y70').pages[0].widgets).toEqual(widgets);
  });

  it('lets a loaded app win over a held-back copy of the same id', () => {
    const live = { id: OFF_ID, name: 'Live', version: '1.0.0', surfaces: [], capabilities: {}, source: 'bundled' };
    _seedMarketplaceRegistryForTests([live] as never, [{ id: OFF_ID, name: 'Held', version: '0.1.0', source: 'user', reason: 'id_collision' }]);
    expect(isOffMarketplaceType(OFF_TYPE)).toBe(false);
    expect(lookupApp(OFF_TYPE)?.meta.i18nKey).toBe('Live');
  });

  it('keeps a freeform span it was resized to', () => {
    _seedMarketplaceRegistryForTests([], [{ id: OFF_ID, name: 'Sideloaded', version: '1.0.0', source: 'local', reason: 'developer_mode_off' }]);
    const widgets: PanelWidget[] = [{ id: 'f', type: OFF_TYPE, size: '5x3', col: 0, row: 0 }];
    expect(normalizePanelLayout(layoutWith(widgets), 'desktop').pages[0].widgets).toEqual(widgets);
  });

  it('resolves to a manifest that is never offered in the picker', () => {
    _seedMarketplaceRegistryForTests([], [{ id: OFF_ID, name: 'Sideloaded', version: '1.0.0', source: 'local', reason: 'id_collision' }]);
    const def = lookupApp(OFF_TYPE);
    expect(def?.meta.listed).toBe(false);
    expect(def?.Page).toBeUndefined();
  });

  it('keeps its sidebar pin and recent entry', () => {
    _seedMarketplaceRegistryForTests([], [{ id: OFF_ID, name: 'Sideloaded', version: '1.0.0', source: 'local', reason: 'developer_mode_off' }]);
    expect(sanitizePinnedTail(['monitoring', OFF_TYPE])).toEqual(['monitoring', OFF_TYPE]);
    expect(sanitizeRecents([OFF_TYPE])).toEqual([OFF_TYPE]);
  });
});
