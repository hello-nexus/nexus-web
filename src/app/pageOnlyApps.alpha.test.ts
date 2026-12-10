import { describe, expect, it, vi } from 'vitest';

// The internal-alpha shape: dev tools off, the alpha flag on. See pageOnlyApps.prod.test.ts for the release shape.
vi.mock('../lib/devTools', () => ({ DEV_TOOLS: false }));
vi.mock('../lib/internalAlpha', () => ({ INTERNAL_ALPHA: true }));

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
