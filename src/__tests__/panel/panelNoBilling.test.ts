import { describe, expect, it } from 'vitest';
import { reachableFrom } from '../importGraph';

// The phone wrappers (nexus-ios, nexus-android) load only /panel/phone, and the app stores forbid prices,
// purchase buttons and upgrade links there. Billing lives on the dashboard; the panel must never import it.
describe('the panel carries no billing', () => {
  const reached = reachableFrom('app/PanelEntrypoint.tsx');

  it('walks the real panel tree', () => {
    expect(reached).toContain('panel/PanelApp.tsx');
  });

  it('reaches no billing, subscription, PRO badge or Wingman Cloud usage module from the panel entry', () => {
    const forbidden = /(^|\/)(AccountBilling|billing|localBillingBackend|WingmanCloud|wingmanCloud|useWingmanCloud|AccountView|AccountSignedIn|proAccess|useProAccessLoader|NexusProBadge)[^/]*$/i;
    expect(reached.filter(f => forbidden.test(f))).toEqual([]);
  });
});
