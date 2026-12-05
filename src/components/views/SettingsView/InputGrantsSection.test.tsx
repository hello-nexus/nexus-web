import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const revokeInputGrant = vi.hoisted(() => vi.fn());
const reload = vi.hoisted(() => vi.fn(async () => true));
let listings: { id: string; name: string; inputGranted?: boolean }[] = [];
vi.mock('../../../api/appSources', () => ({ revokeInputGrant }));
vi.mock('../../../widgets/marketplaceRegistry', () => ({
  reloadMarketplaceApps: reload,
  getAllMarketplaceListings: () => listings,
  subscribeMarketplaceRegistry: () => () => {},
}));
vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

import { InputGrantsSection } from './InputGrantsSection';

beforeEach(() => { revokeInputGrant.mockReset(); reload.mockClear(); listings = []; });
afterEach(cleanup);

describe('InputGrantsSection', () => {
  it('shows nothing while no app holds a grant', () => {
    listings = [{ id: 'a.b', name: 'App' }];
    const { container } = render(<InputGrantsSection />);
    expect(container.textContent).toBe('');
  });

  it('lists each granted app and revokes it, then refetches the listings', async () => {
    listings = [{ id: 'a.b', name: 'Keys App', inputGranted: true }, { id: 'c.d', name: 'Other' }];
    revokeInputGrant.mockResolvedValue({ error: false, msg: '' });
    render(<InputGrantsSection />);
    expect(screen.queryByText('Other')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /wingman.widgets.revoke/ }));

    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(revokeInputGrant).toHaveBeenCalledWith('a.b');
  });

  it('keeps the row and says so when the service refuses', async () => {
    listings = [{ id: 'a.b', name: 'Keys App', inputGranted: true }];
    revokeInputGrant.mockResolvedValue(null);
    render(<InputGrantsSection />);

    fireEvent.click(screen.getByRole('button', { name: /wingman.widgets.revoke/ }));

    await waitFor(() => expect(revokeInputGrant).toHaveBeenCalled());
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText('Keys App')).toBeTruthy();
  });
});
