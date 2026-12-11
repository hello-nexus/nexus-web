import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WingmanCloudNotice, WingmanCloudUsageSummary, type WingmanCloudSubscribe } from './WingmanCloudNotice';
import type { WingmanCloudNoticeReason } from './wingmanCloud';
import { BILLING_CONFIG } from '../../../api/billingMock';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

describe('WingmanCloudNotice', () => {
  it.each<[WingmanCloudNoticeReason, string, string]>([
    ['signed_out', 'wingman.cloud.unavailable.signedOut', 'account.signIn.submit'],
    ['not_entitled', 'wingman.cloud.unavailable.notEntitled', 'wingman.cloud.openBilling'],
    ['allowance_exhausted', 'wingman.cloud.unavailable.allowanceExhausted', 'wingman.cloud.openBilling'],
    ['ai_disabled', 'wingman.cloud.unavailable.aiDisabled', 'wingman.cloud.openBilling'],
    ['offline', 'wingman.cloud.unavailable.offline', 'wingman.cloud.openBilling'],
  ])('%s: shows its message and a link to Account > Billing', (reason, message, action) => {
    const onOpenBilling = vi.fn();
    render(<WingmanCloudNotice unavailable={{ reason, resetsAt: null }} onOpenBilling={onOpenBilling} />);

    expect(screen.getByText(message)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: action }));
    expect(onOpenBilling).toHaveBeenCalledTimes(1);
  });

  it('tells an account without billing that Wingman Cloud is not available, with no subscription copy and no link', () => {
    render(<WingmanCloudNotice unavailable={{ reason: 'not_available', resetsAt: null }} />);
    expect(screen.getByText('wingman.cloud.unavailable.notAvailable')).toBeInTheDocument();
    expect(screen.queryByText('wingman.cloud.unavailable.notEntitled')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names the reset date of an exhausted allowance when it is known', () => {
    render(<WingmanCloudNotice unavailable={{ reason: 'allowance_exhausted', resetsAt: '2027-01-10T12:00:00Z' }} />);
    expect(screen.getByText('wingman.cloud.unavailable.allowanceExhaustedUntil {"date":"Jan 10, 2027"}')).toBeInTheDocument();
  });

  it('shows the message without a link where the app has no account page', () => {
    render(<WingmanCloudNotice unavailable={{ reason: 'not_entitled', resetsAt: null }} />);
    expect(screen.getByText('wingman.cloud.unavailable.notEntitled')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('the card variant keeps the same message and action', () => {
    const onOpenBilling = vi.fn();
    render(<WingmanCloudNotice unavailable={{ reason: 'signed_out', resetsAt: null }} onOpenBilling={onOpenBilling} variant="card" />);
    expect(screen.getByText('wingman.cloud.unavailable.signedOut')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'account.signIn.submit' }));
    expect(onOpenBilling).toHaveBeenCalledTimes(1);
  });
});

describe('WingmanCloudNotice with a direct Subscribe', () => {
  const offer = (overrides: Partial<WingmanCloudSubscribe> = {}): WingmanCloudSubscribe => ({
    plan: BILLING_CONFIG.plans[0], firstChargeNote: null, busy: false, error: null, onSubscribe: vi.fn(), onOpenTerms: vi.fn(), ...overrides,
  });

  it.each(['notice', 'card'] as const)('%s: Subscribe takes the place of the Billing link, with the terms line and its link', (variant) => {
    const onOpenBilling = vi.fn();
    const subscribe = offer();
    render(<WingmanCloudNotice unavailable={{ reason: 'not_entitled', resetsAt: null }} onOpenBilling={onOpenBilling} subscribe={subscribe} variant={variant} />);

    expect(screen.getByText('wingman.cloud.unavailable.notEntitled')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'wingman.cloud.openBilling' })).toBeNull();
    expect(screen.getByText('account.billing.clickwrap.month {"plan":"Nexus Pro","price":"$9.99"}')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'account.billing.subscribe' }));
    expect(subscribe.onSubscribe).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('link', { name: 'account.billing.terms' }));
    expect(subscribe.onOpenTerms).toHaveBeenCalledExactlyOnceWith('https://hellonexus.com/terms');
    expect(onOpenBilling).not.toHaveBeenCalled();
  });

  it('shows the deferred first charge and a failed start', () => {
    render(<WingmanCloudNotice unavailable={{ reason: 'not_entitled', resetsAt: null }} subscribe={offer({ firstChargeNote: 'first charge later', error: 'could not start' })} />);
    expect(screen.getByText('first charge later')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('could not start');
  });
});

describe('WingmanCloudNotice settings action', () => {
  it('offers a secondary action that opens Settings > Wingman, beside the billing action', () => {
    const onOpenSettings = vi.fn();
    render(<WingmanCloudNotice unavailable={{ reason: 'not_entitled', resetsAt: null }} onOpenBilling={() => {}} onOpenSettings={onOpenSettings} />);
    expect(screen.getByRole('button', { name: 'wingman.cloud.openBilling' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.mode.change' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('shows no settings action when none is given', () => {
    render(<WingmanCloudNotice unavailable={{ reason: 'not_entitled', resetsAt: null }} onOpenBilling={() => {}} />);
    expect(screen.queryByRole('button', { name: 'wingman.mode.change' })).toBeNull();
  });
});

describe('WingmanCloudUsageSummary', () => {
  it('shows the percent used as text and as the meter value', () => {
    render(<WingmanCloudUsageSummary usage={{ usedPercent: 42, resetsAt: '2027-01-10T12:00:00Z', exhausted: false }} />);
    expect(screen.getByText('wingman.cloud.usage.percent {"percent":"42"}')).toBeInTheDocument();
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '42');
  });

  it('puts the reset date in the hover tooltip, not in the visible text', () => {
    render(<WingmanCloudUsageSummary usage={{ usedPercent: 42, resetsAt: '2027-01-10T12:00:00Z', exhausted: false }} />);
    expect(screen.queryByText(/wingman\.cloud\.usage\.resets/)).not.toBeInTheDocument();
    expect(screen.getByRole('meter')).not.toHaveAttribute('title');
    act(() => { screen.getByRole('meter').focus(); });
    expect(screen.getByRole('meter')).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('wingman.cloud.usage.resets {"date":"Jan 10, 2027"}');
  });

  it('clamps above 100 and below 0', () => {
    const { rerender } = render(<WingmanCloudUsageSummary usage={{ usedPercent: 142, resetsAt: null, exhausted: true }} />);
    expect(screen.getByText('wingman.cloud.usage.percent {"percent":"100"}')).toBeInTheDocument();
    rerender(<WingmanCloudUsageSummary usage={{ usedPercent: -5, resetsAt: null, exhausted: false }} />);
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '0');
  });

  it('renders nothing for a non-finite percent', () => {
    const { container } = render(<WingmanCloudUsageSummary usage={{ usedPercent: Number.NaN, resetsAt: null, exhausted: false }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
