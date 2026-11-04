import { describe, expect, it } from 'vitest';
import { isPageOnlyAppKey } from './pageOnlyApps';
import { isPinnableAppKey } from './sidebarAppKeys';
import { listSidebarAppKeys } from './sidebarApps';

describe('page-only apps with dev tools', () => {
  it('lists wingman in the sidebar and lets it be pinned', () => {
    expect(isPageOnlyAppKey('wingman')).toBe(true);
    expect(isPinnableAppKey('wingman')).toBe(true);
    expect(listSidebarAppKeys()).toContain('wingman');
  });
});
