import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_ME_ACTIVE, BILLING_ME_COMPLIMENTARY, BILLING_ME_NONE } from '../api/billingMock';
import { billingEpoch, noteBillingMe as note, resetProAccess } from '../lib/proAccess';
import type { BillingMe } from '../api/billingBackend';

const noteBillingMe = (me: BillingMe | null) => (me ? note(me, billingEpoch()) : resetProAccess());

vi.mock('../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
const build = vi.hoisted(() => ({ devTools: true, internalAlpha: false }));
vi.mock('../lib/devTools', () => ({ get DEV_TOOLS() { return build.devTools; } }));
vi.mock('../lib/internalAlpha', () => ({ get INTERNAL_ALPHA() { return build.internalAlpha; } }));

import { SidebarBrand } from './sidebar';

const renderBrand = (compact: boolean) => render(<SidebarBrand compact={compact} onLogoClick={() => {}} logoLabel="Apps" />);
const badge = () => screen.queryByRole('img', { name: 'PRO' });

beforeEach(() => {
  build.devTools = true;
  build.internalAlpha = false;
});
afterEach(() => { act(() => noteBillingMe(null)); });

describe('SidebarBrand PRO badge', () => {
  it('shows nothing for an account without Pro access: the brand row is today\'s', () => {
    const baseline = renderBrand(false).container.innerHTML;
    act(() => noteBillingMe(BILLING_ME_NONE));
    expect(badge()).toBeNull();
    expect(document.body.querySelector('div')?.innerHTML).toBe(baseline);
  });

  it.each([['a paid plan', BILLING_ME_ACTIVE], ['a complimentary plan', BILLING_ME_COMPLIMENTARY]])('expanded, with %s: sits after the wordmark at the wordmark height', (_name, me) => {
    act(() => noteBillingMe(me));
    renderBrand(false);
    const svg = badge();
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('height')).toBe('16');
    expect(screen.getByRole('button', { name: 'Apps' })).toContainElement(svg as unknown as HTMLElement);
    const marks = [...screen.getByRole('button', { name: 'Apps' }).querySelectorAll('svg')].map(s => s.getAttribute('aria-label'));
    expect(marks).toEqual(['Nexus', 'Nexus', 'PRO']);
  });

  it('collapsed: a small badge anchored to the row, outside the logo button, with the mark untouched', () => {
    const without = renderBrand(true);
    const markBefore = screen.getByRole('button', { name: 'Apps' }).innerHTML;
    without.unmount();

    act(() => noteBillingMe(BILLING_ME_ACTIVE));
    const { container } = renderBrand(true);
    const svg = badge();
    expect(svg?.getAttribute('height')).toBe('12');
    const button = screen.getByRole('button', { name: 'Apps' });
    expect(button).not.toContainElement(svg as unknown as HTMLElement);
    expect(button.innerHTML).toBe(markBefore);
    expect(svg?.parentElement).toBe(container.firstElementChild);
  });

  it('follows the account: appears on gaining Pro and goes on losing it', () => {
    renderBrand(false);
    expect(badge()).toBeNull();
    act(() => noteBillingMe(BILLING_ME_ACTIVE));
    expect(badge()).not.toBeNull();
    act(() => noteBillingMe(null));
    expect(badge()).toBeNull();
  });

  it('a build with neither dev tools nor the internal-alpha flag never shows it, expanded or collapsed', () => {
    build.devTools = false;
    const expanded = renderBrand(false);
    const expandedBaseline = expanded.container.innerHTML;
    expanded.unmount();
    const collapsed = renderBrand(true);
    const collapsedBaseline = collapsed.container.innerHTML;
    collapsed.unmount();

    act(() => noteBillingMe(BILLING_ME_ACTIVE));
    const proExpanded = renderBrand(false);
    expect(badge()).toBeNull();
    expect(proExpanded.container.innerHTML).toBe(expandedBaseline);
    proExpanded.unmount();
    expect(renderBrand(true).container.innerHTML).toBe(collapsedBaseline);
  });

  it('an internal alpha build (dev tools off) shows it', () => {
    build.devTools = false;
    build.internalAlpha = true;
    act(() => noteBillingMe(BILLING_ME_ACTIVE));
    renderBrand(false);
    expect(badge()).not.toBeNull();
  });
});
