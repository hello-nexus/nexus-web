import { describe, it, expect, vi } from 'vitest';

// DEV_TOOLS is `import.meta.env.DEV || __DEV_TOOLS__`, so it is true for the
// whole suite and the rest of the tests only ever cover the gate's open path.
// Mocking the module is how the release shape gets tested at all - the same
// trick providers.unofficial.test.ts uses for OFFICIAL_BUILD.
vi.mock('../lib/devTools', () => ({ DEV_TOOLS: false }));
vi.mock('../lib/wingmanBuild', () => ({ WINGMAN_BUILD: false }));

import { PAGE_ONLY_APPS, isPageOnlyAppKey } from './pageOnlyApps';
import { isPinnableAppKey, sanitizePinnedTail } from './sidebarAppKeys';
import { catalogEntriesFor } from '../panel/editor/PanelWidgetCatalog';
import { listSidebarAppKeys } from './sidebarApps';

describe('page-only apps without dev tools', () => {
  it('registers the store and lets it be pinned, but not by default: it ships on release builds', () => {
    expect(isPageOnlyAppKey('store')).toBe(true);
    expect(isPinnableAppKey('store')).toBe(true);
    expect(sanitizePinnedTail(['store'])).toEqual(['store']);
    expect(sanitizePinnedTail(undefined)).not.toContain('store');
    expect(sanitizePinnedTail(undefined)).not.toContain('build');
  });

  it('registers build and lets it be pinned: the page and the widget tile both ship on release builds', () => {
    expect(PAGE_ONLY_APPS.build).toBeDefined();
    expect(isPageOnlyAppKey('build')).toBe(true);
    expect(isPinnableAppKey('build')).toBe(true);
    expect(sanitizePinnedTail(['build'])).toEqual(['build']);
    expect(listSidebarAppKeys()).toContain('build');
    expect(catalogEntriesFor('desktop').map(([type]) => type)).toContain('build');
  });

  it('keeps frames registered and pinnable: it ships on release builds', () => {
    expect(isPageOnlyAppKey('frames')).toBe(true);
    expect(isPinnableAppKey('frames')).toBe(true);
    expect(sanitizePinnedTail(['frames'])).toEqual(['frames']);
  });

  it('leaves wingman unregistered and unpinnable: it is a dev-tools page', () => {
    expect(isPageOnlyAppKey('wingman')).toBe(false);
    expect(isPinnableAppKey('wingman')).toBe(false);
    expect(listSidebarAppKeys()).not.toContain('wingman');
  });
});
