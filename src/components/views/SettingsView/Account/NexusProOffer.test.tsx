import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProFeatureList, ProHero, proFeatures } from './NexusProOffer';

vi.mock('../../../../lib/i18n', () => ({ useTranslation: () => ({ language: 'en-US', t: (key: string) => key }) }));

describe('proFeatures', () => {
  it('lists copy for known entitlement ids in order and drops ids this build has no copy for', () => {
    expect(proFeatures(['future_thing', 'wingman_cloud'])).toHaveLength(1);
    expect(proFeatures(['toString'])).toEqual([]);
  });
});

describe('Pro offer pieces', () => {
  it('the hero shows the badge, the plan name and the pitch', () => {
    render(<ProHero planName="Nexus Pro" pitch="pitch" />);
    expect(screen.getByRole('img', { name: 'PRO' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Nexus Pro' })).toBeInTheDocument();
    expect(screen.getByText('pitch')).toBeInTheDocument();
  });

  it('the list shows each feature name, description and note, and nothing for none', () => {
    const { container, rerender } = render(<ProFeatureList features={proFeatures(['wingman_cloud'])} />);
    expect(screen.getByText('wingman.mode.cloud')).toBeInTheDocument();
    expect(screen.getByText('account.billing.pro.wingman.description')).toBeInTheDocument();
    expect(screen.getByText('account.billing.pro.wingman.allowance')).toBeInTheDocument();
    rerender(<ProFeatureList features={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
