import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_ME_ACTIVE, BILLING_ME_COMPLIMENTARY, BILLING_ME_NONE } from '../api/billingMock';
import type { BillingMe } from '../api/billingBackend';

const account = vi.hoisted(() => ({ me: null as BillingMe | null, serial: 0 }));
vi.mock('../api/localBillingBackend', () => ({
  localBillingBackend: {
    surface: 'app',
    getMe: async () => (account.me ? { ok: true, data: account.me } : { ok: false, status: 403, code: 'no_session' }),
    getConfig: async () => null,
  },
}));

vi.mock('../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
const build = vi.hoisted(() => ({ devTools: true, internalAlpha: false }));
vi.mock('../lib/devTools', () => ({ get DEV_TOOLS() { return build.devTools; } }));
vi.mock('../lib/internalAlpha', () => ({ get INTERNAL_ALPHA() { return build.internalAlpha; } }));
vi.mock('../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.devTools || build.internalAlpha; } }));

import { appBilling } from '../lib/appBillingLive';
import { SidebarBrand } from './sidebar';

/** Signs an account with this billing state in to the app's billing state (null signs out) and lets its read land. */
async function signIn(me: BillingMe | null) {
  account.me = me;
  account.serial += 1;
  await act(async () => {
    appBilling.setAccount(me ? `acct-${account.serial}` : null);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  });
}

const renderBrand = (compact: boolean) => render(<SidebarBrand compact={compact} onLogoClick={() => {}} logoLabel="Apps" />);
const badge = () => screen.queryByRole('img', { name: 'PRO' });

beforeEach(() => {
  build.devTools = true;
  build.internalAlpha = false;
});
afterEach(async () => { await signIn(null); });

describe('SidebarBrand PRO badge', () => {
  it('shows nothing for an account without Pro access: the brand row is today\'s', async () => {
    const baseline = renderBrand(false).container.innerHTML;
    await signIn(BILLING_ME_NONE);
    expect(badge()).toBeNull();
    expect(document.body.querySelector('div')?.innerHTML).toBe(baseline);
  });

  it.each([['a paid plan', BILLING_ME_ACTIVE], ['a complimentary plan', BILLING_ME_COMPLIMENTARY]])('expanded, with %s: sits after the wordmark at the wordmark height', async (_name, me) => {
    await signIn(me);
    renderBrand(false);
    const svg = badge();
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('height')).toBe('16');
    expect(screen.getByRole('button', { name: 'Apps' })).toContainElement(svg as unknown as HTMLElement);
    const marks = [...screen.getByRole('button', { name: 'Apps' }).querySelectorAll('svg')].map(s => s.getAttribute('aria-label'));
    expect(marks).toEqual(['Nexus', 'Nexus', 'PRO']);
  });

  it('collapsed: a small badge anchored to the row, outside the logo button, with the mark untouched', async () => {
    const without = renderBrand(true);
    const markBefore = screen.getByRole('button', { name: 'Apps' }).innerHTML;
    without.unmount();

    await signIn(BILLING_ME_ACTIVE);
    const { container } = renderBrand(true);
    const svg = badge();
    expect(svg?.getAttribute('height')).toBe('16');
    const button = screen.getByRole('button', { name: 'Apps' });
    expect(button).not.toContainElement(svg as unknown as HTMLElement);
    expect(button.innerHTML).toBe(markBefore);
    expect(svg?.parentElement).toBe(container.firstElementChild);
  });

  it('follows the account: appears on gaining Pro and goes on losing it', async () => {
    renderBrand(false);
    expect(badge()).toBeNull();
    await signIn(BILLING_ME_ACTIVE);
    expect(badge()).not.toBeNull();
    await signIn(null);
    expect(badge()).toBeNull();
  });

  it('a build with neither dev tools nor the internal-alpha flag never shows it, expanded or collapsed', async () => {
    build.devTools = false;
    const expanded = renderBrand(false);
    const expandedBaseline = expanded.container.innerHTML;
    expanded.unmount();
    const collapsed = renderBrand(true);
    const collapsedBaseline = collapsed.container.innerHTML;
    collapsed.unmount();

    await signIn(BILLING_ME_ACTIVE);
    const proExpanded = renderBrand(false);
    expect(badge()).toBeNull();
    expect(proExpanded.container.innerHTML).toBe(expandedBaseline);
    proExpanded.unmount();
    expect(renderBrand(true).container.innerHTML).toBe(collapsedBaseline);
  });

  it('an internal alpha build (dev tools off) shows it', async () => {
    build.devTools = false;
    build.internalAlpha = true;
    await signIn(BILLING_ME_ACTIVE);
    renderBrand(false);
    expect(badge()).not.toBeNull();
  });
});
