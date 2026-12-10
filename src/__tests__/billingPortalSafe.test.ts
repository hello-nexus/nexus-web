import { describe, expect, it } from 'vitest';
import { reachableFrom } from './importGraph';

// The Build portal mounts these through @app with only the defines its own vite config sets. A module that
// reads __OFFICIAL_BUILD__ or __INTERNAL_ALPHA__, or the app's settings hook (which imports the whole widget
// registry), would throw at load there or drag the app into the portal bundle.
describe('the billing modules the Build portal mounts stay portal-safe', () => {
  const forbidden = /^(lib\/officialBuild|lib\/internalAlpha|hooks\/useUiSettings|api\/localBillingBackend|sandbox\/|panel\/|app\/)/;

  it.each([
    'components/views/SettingsView/Account/AccountBillingSection.tsx',
    'components/views/SettingsView/Account/useBillingAccess.ts',
    'components/views/SettingsView/Account/billingSession.ts',
    'components/views/SettingsView/Account/BillingSubscribe.tsx',
    'components/views/SettingsView/Account/BillingEmbedModal.tsx',
    'components/views/SettingsView/Account/useBillingEnabled.ts',
    'components/icons/NexusProBadge.tsx',
    'api/directApiBackend.ts',
    'api/billingMock.ts',
  ])('%s', (entry) => {
    const reached = reachableFrom(entry);
    expect(reached).toContain(entry);
    expect(reached.filter(f => forbidden.test(f))).toEqual([]);
  });

  it('the account page\'s billing switch pulls in none of the billing page', () => {
    const reached = reachableFrom('components/views/SettingsView/Account/useBillingEnabled.ts');
    expect(reached.filter(f => f !== 'components/views/SettingsView/Account/useBillingEnabled.ts')).toEqual([]);
  });

  it('would catch the app-only modules: the in-app Account view does reach them', () => {
    expect(reachableFrom('components/views/SettingsView/Account/AccountView.tsx').some(f => forbidden.test(f))).toBe(true);
  });
});
