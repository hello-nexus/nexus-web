import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BILLING_CONFIG, BILLING_ME_ACTIVE, BILLING_ME_NONE } from '../../../../api/billingMock';
import { BILLING_EMBED_LOAD_TIMEOUT_MS, BillingEmbedHost, BillingEmbedModal } from './BillingEmbedModal';
import type { BillingController, BillingEmbed, BillingOn } from './billingSession';

vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const ORIGIN = 'https://api.hellonexus.com';
const CHECKOUT: BillingEmbed = {
  kind: 'checkout', src: `${ORIGIN}/billing/embed#cs=cs_test_secret`, origin: ORIGIN, plan: BILLING_CONFIG.plans[0], baseline: BILLING_ME_NONE,
};
const CARD: BillingEmbed = { ...CHECKOUT, kind: 'card', plan: null, baseline: BILLING_ME_ACTIVE };

function makeController(overrides: Partial<BillingController> = {}) {
  return {
    setMe: vi.fn(), reload: vi.fn(async () => {}), reloadConfig: vi.fn(async () => {}), checkout: vi.fn(async () => null),
    changeCard: vi.fn(async () => null), embedCompleted: vi.fn(), closeEmbed: vi.fn(),
    openEmbedInBrowser: vi.fn(async () => ({ ok: true as const, mode: 'hosted' as const })),
    reopenCheckout: vi.fn(), stopWaiting: vi.fn(), clearTimedOut: vi.fn(), ...overrides,
  } satisfies BillingController;
}

const frame = () => document.querySelector('iframe') as HTMLIFrameElement;
const post = (origin: string, source: MessageEventSource | null, data: unknown) => {
  act(() => { window.dispatchEvent(new MessageEvent('message', { origin, source, data })); });
};
const DONE = { type: 'nexus-billing', state: 'complete' };

afterEach(() => { vi.useRealTimers(); });

describe('BillingEmbedModal', () => {
  it('frames the embed page with its secret in the fragment, allowed to take payments, under the plan\'s name', () => {
    render(<BillingEmbedModal embed={CHECKOUT} controller={makeController()} />);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('account.billing.embed.title {"plan":"Nexus Pro"}');
    expect(frame().getAttribute('src')).toBe(CHECKOUT.src);
    expect(frame().getAttribute('allow')).toBe('payment');
    expect(frame().getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame().hasAttribute('sandbox')).toBe(false);
    expect(frame().getAttribute('title')).toBe('account.billing.embed.title {"plan":"Nexus Pro"}');
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['confirm.cancel']);
  });

  it('titles a card change as the button that opened it', () => {
    render(<BillingEmbedModal embed={CARD} controller={makeController()} />);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('account.billing.changeCard');
  });

  it('takes "done" only from the framed page: its origin and its window', () => {
    const controller = makeController();
    render(<BillingEmbedModal embed={CHECKOUT} controller={controller} />);
    const inner = frame().contentWindow;
    expect(inner).not.toBeNull();

    post('https://evil.example', inner, DONE);
    post(`${ORIGIN}.evil.example`, inner, DONE);
    post(ORIGIN, window, DONE);
    post(ORIGIN, null, DONE);
    post(ORIGIN, inner, { type: 'nexus-billing', state: 'ready' });
    post(ORIGIN, inner, { type: 'nexus-billing', state: 'error' });
    post(ORIGIN, inner, { type: 'nexus-billing', state: 'paid' });
    post(ORIGIN, inner, { type: 'other', state: 'complete' });
    post(ORIGIN, inner, 'complete');
    expect(controller.embedCompleted).not.toHaveBeenCalled();

    post(ORIGIN, inner, DONE);
    expect(controller.embedCompleted).toHaveBeenCalledTimes(1);
  });

  it('stops listening once it is gone', () => {
    const controller = makeController();
    const view = render(<BillingEmbedModal embed={CHECKOUT} controller={controller} />);
    const inner = frame().contentWindow;
    view.unmount();
    post(ORIGIN, inner, DONE);
    expect(controller.embedCompleted).not.toHaveBeenCalled();
  });

  it('Cancel closes the form; Escape and a click outside do not', () => {
    const controller = makeController();
    render(<BillingEmbedModal embed={CHECKOUT} controller={controller} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(controller.closeEmbed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
    expect(controller.closeEmbed).toHaveBeenCalledTimes(1);
    expect(controller.openEmbedInBrowser).not.toHaveBeenCalled();
  });

  it('shows a spinner until the form says it is ready; a load event alone does not count (a refused frame fires it too)', () => {
    render(<BillingEmbedModal embed={CHECKOUT} controller={makeController()} />);
    const spinner = () => frame().parentElement?.querySelector('span');
    expect(spinner()).not.toBeNull();
    fireEvent.load(frame());
    expect(spinner()).not.toBeNull();
    post(ORIGIN, frame().contentWindow, { type: 'nexus-billing', state: 'ready' });
    expect(spinner()).toBeNull();
  });

  it('a form that says nothing in time offers the browser in its place, Cancel still first', async () => {
    vi.useFakeTimers();
    const controller = makeController();
    render(<BillingEmbedModal embed={CHECKOUT} controller={controller} />);
    fireEvent.load(frame());
    act(() => { vi.advanceTimersByTime(BILLING_EMBED_LOAD_TIMEOUT_MS - 1); });
    expect(screen.queryByText('account.billing.embed.failed')).toBeNull();
    expect(screen.queryByRole('button', { name: 'account.billing.embed.openInBrowser' })).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });

    expect(screen.getByText('account.billing.embed.failed')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['confirm.cancel', 'account.billing.embed.openInBrowser']);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'account.billing.embed.openInBrowser' })); });
    expect(controller.openEmbedInBrowser).toHaveBeenCalledTimes(1);
  });

  it('a form that reports an error offers the browser at once', () => {
    render(<BillingEmbedModal embed={CHECKOUT} controller={makeController()} />);
    post(ORIGIN, frame().contentWindow, { type: 'nexus-billing', state: 'error' });
    expect(screen.getByText('account.billing.embed.failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'account.billing.embed.openInBrowser' })).toBeInTheDocument();
  });

  it('the form saying it is ready keeps the browser out of it, before and after the clock runs out', () => {
    vi.useFakeTimers();
    render(<BillingEmbedModal embed={CHECKOUT} controller={makeController()} />);
    post(ORIGIN, frame().contentWindow, { type: 'nexus-billing', state: 'ready' });
    act(() => { vi.advanceTimersByTime(BILLING_EMBED_LOAD_TIMEOUT_MS * 2); });
    expect(screen.queryByText('account.billing.embed.failed')).toBeNull();
    expect(screen.queryByRole('button', { name: 'account.billing.embed.openInBrowser' })).toBeNull();
  });

  it('"ready" and "error" from anywhere but the framed page change nothing', () => {
    vi.useFakeTimers();
    render(<BillingEmbedModal embed={CHECKOUT} controller={makeController()} />);
    post('https://evil.example', frame().contentWindow, { type: 'nexus-billing', state: 'error' });
    post(ORIGIN, window, { type: 'nexus-billing', state: 'error' });
    expect(screen.queryByRole('button', { name: 'account.billing.embed.openInBrowser' })).toBeNull();
    post('https://evil.example', frame().contentWindow, { type: 'nexus-billing', state: 'ready' });
    post(ORIGIN, window, { type: 'nexus-billing', state: 'ready' });
    act(() => { vi.advanceTimersByTime(BILLING_EMBED_LOAD_TIMEOUT_MS); });
    expect(screen.getByRole('button', { name: 'account.billing.embed.openInBrowser' })).toBeInTheDocument();
  });

  it('a late "ready" takes the fallback away again', () => {
    vi.useFakeTimers();
    render(<BillingEmbedModal embed={CHECKOUT} controller={makeController()} />);
    act(() => { vi.advanceTimersByTime(BILLING_EMBED_LOAD_TIMEOUT_MS); });
    expect(screen.getByRole('button', { name: 'account.billing.embed.openInBrowser' })).toBeInTheDocument();
    post(ORIGIN, frame().contentWindow, { type: 'nexus-billing', state: 'ready' });
    expect(screen.queryByRole('button', { name: 'account.billing.embed.openInBrowser' })).toBeNull();
    expect(screen.queryByText('account.billing.embed.failed')).toBeNull();
  });

  it('says why the browser could not be opened and stays', async () => {
    vi.useFakeTimers();
    const controller = makeController({ openEmbedInBrowser: vi.fn(async () => ({ ok: false as const, status: 502, code: 'offline' })) });
    render(<BillingEmbedModal embed={CHECKOUT} controller={controller} />);
    act(() => { vi.advanceTimersByTime(BILLING_EMBED_LOAD_TIMEOUT_MS); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'account.billing.embed.openInBrowser' })); });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(frame()).not.toBeNull();
  });
});

describe('BillingEmbedHost', () => {
  const on = (embed: BillingEmbed | null): BillingOn => ({
    status: 'on', me: BILLING_ME_NONE, config: BILLING_CONFIG, readAt: 1, waiting: null, timedOut: false, embed,
  });

  it('renders nothing without an open form, or without billing', () => {
    const controller = makeController();
    const none = render(<BillingEmbedHost access={on(null)} controller={controller} />);
    expect(none.container).toBeEmptyDOMElement();
    expect(document.querySelector('iframe')).toBeNull();
    none.unmount();
    render(<BillingEmbedHost access={{ status: 'off' }} controller={controller} />);
    render(<BillingEmbedHost access={{ status: 'loading' }} controller={controller} />);
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('shows the open form and takes it away when the state drops it', () => {
    const controller = makeController();
    const view = render(<BillingEmbedHost access={on(CHECKOUT)} controller={controller} />);
    expect(frame().getAttribute('src')).toBe(CHECKOUT.src);
    view.rerender(<BillingEmbedHost access={on(null)} controller={controller} />);
    expect(document.querySelector('iframe')).toBeNull();
  });
});
