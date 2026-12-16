import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// A cold module graph per flavor is slow under load.
vi.setConfig({ testTimeout: 30_000 });

// The billing hooks are chosen when the module loads, so each flavor gets a fresh module graph.
const build = vi.hoisted(() => ({ wingman: false }));
vi.mock('./wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.wingman; } }));

const live = vi.hoisted(() => ({ loader: vi.fn(), billing: vi.fn(), pro: vi.fn() }));
vi.mock('./appBillingLive', () => ({
  useAppBillingLoader: live.loader,
  useAppBilling: live.billing,
  useHasProAccess: live.pro,
}));

async function load(wingman: boolean) {
  build.wingman = wingman;
  vi.resetModules();
  return import('./appBilling');
}

describe('app billing in the public flavor', () => {
  it('is off for everyone and never starts the billing session', async () => {
    const billing = await load(false);
    renderHook(() => billing.useAppBillingLoader('acct-1', true));
    expect(renderHook(() => billing.useAppBilling()).result.current.access).toEqual({ status: 'off' });
    expect(renderHook(() => billing.useHasProAccess()).result.current).toBe(false);
    expect(live.loader).not.toHaveBeenCalled();
    expect(live.billing).not.toHaveBeenCalled();
    expect(live.pro).not.toHaveBeenCalled();
  });
});

describe('app billing in a Wingman build', () => {
  it('is the live session', async () => {
    const billing = await load(true);
    expect(billing.useAppBillingLoader).toBe(live.loader);
    expect(billing.useAppBilling).toBe(live.billing);
    expect(billing.useHasProAccess).toBe(live.pro);
  });
});
