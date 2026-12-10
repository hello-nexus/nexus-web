import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WingmanCloudNotice, WingmanCloudUsageSummary } from './WingmanCloudNotice';
import type { WingmanCloudReason } from './wingmanCloud';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

describe('WingmanCloudNotice', () => {
  it.each<[WingmanCloudReason, string, string]>([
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

describe('WingmanCloudUsageSummary', () => {
  it('shows the percent used and the reset date', () => {
    render(<WingmanCloudUsageSummary usage={{ usedPercent: 42, resetsAt: '2027-01-10T12:00:00Z', exhausted: false }} />);
    expect(screen.getByText('wingman.cloud.usage.summary {"percent":"42","date":"Jan 10, 2027"}')).toBeInTheDocument();
  });

  it('shows the percent alone when no reset date is known', () => {
    render(<WingmanCloudUsageSummary usage={{ usedPercent: 142, resetsAt: null, exhausted: true }} />);
    expect(screen.getByText('wingman.cloud.usage.value {"percent":"100"}')).toBeInTheDocument();
  });
});
