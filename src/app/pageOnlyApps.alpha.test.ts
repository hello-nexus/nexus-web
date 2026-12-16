import { describe, expect, it, vi } from 'vitest';

// A Wingman build without dev tools, as an internal alpha is. See pageOnlyApps.prod.test.ts for the release shape.
vi.mock('../lib/wingmanBuild', () => ({ WINGMAN_BUILD: true }));

import { isPageOnlyAppKey } from './pageOnlyApps';
import { isPinnableAppKey } from './sidebarAppKeys';
import { listSidebarAppKeys } from './sidebarApps';

describe('page-only apps in an internal alpha build', () => {
  it('registers wingman without dev tools', () => {
    expect(isPageOnlyAppKey('wingman')).toBe(true);
    expect(isPinnableAppKey('wingman')).toBe(true);
    expect(listSidebarAppKeys()).toContain('wingman');
  });
});
