import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({
  fetchDeveloperMode: vi.fn(),
  setDeveloperMode: vi.fn(),
  dismissMovedNotice: vi.fn(),
}));
let refusedMock: unknown[] = [];
vi.mock('../../../api/appSources', () => api);
vi.mock('../../../widgets/marketplaceRegistry', () => ({
  reloadMarketplaceApps: vi.fn(async () => true),
  getRefusedApps: () => refusedMock,
  getMarketplaceListing: (id: string) => (id === 'com.hellonexus.owner' ? { name: 'Owner App' } : undefined),
  getOffApp: () => undefined,
  subscribeMarketplaceRegistry: () => () => {},
}));
vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, language: 'en' }),
}));

import { DeveloperModeSection } from './DeveloperModeSection';

const status = (over: Record<string, unknown> = {}) => ({
  developerMode: false, movedCount: 0, moved: [], unresolvedCount: 0, showMovedNotice: false, ...over,
});
const toggle = () => screen.getByRole('switch');

beforeEach(() => { Object.values(api).forEach(fn => fn.mockReset()); refusedMock = []; });
afterEach(cleanup);

describe('DeveloperModeSection', () => {
  it('asks once before turning on, and nothing is sent until confirmed', async () => {
    api.fetchDeveloperMode.mockResolvedValue(status());
    api.setDeveloperMode.mockResolvedValue(status({ developerMode: true }));
    render(<DeveloperModeSection serviceOnline />);
    await waitFor(() => expect(toggle()).toBeTruthy());

    fireEvent.click(toggle());
    expect(screen.getByText('settings.developerMode.confirmMessage')).toBeTruthy();
    expect(api.setDeveloperMode).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'settings.developerMode.confirmAction' }));
    await waitFor(() => expect(api.setDeveloperMode).toHaveBeenCalledWith(true));
  });

  it('cancelling the warning leaves the setting off', async () => {
    api.fetchDeveloperMode.mockResolvedValue(status());
    render(<DeveloperModeSection serviceOnline />);
    await waitFor(() => expect(toggle()).toBeTruthy());
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
    expect(api.setDeveloperMode).not.toHaveBeenCalled();
  });

  it('turns off immediately with no prompt', async () => {
    api.fetchDeveloperMode.mockResolvedValue(status({ developerMode: true }));
    api.setDeveloperMode.mockResolvedValue(status());
    render(<DeveloperModeSection serviceOnline />);
    await waitFor(() => expect(toggle()).toBeTruthy());
    fireEvent.click(toggle());
    await waitFor(() => expect(api.setDeveloperMode).toHaveBeenCalledWith(false));
    expect(screen.queryByText('settings.developerMode.confirmMessage')).toBeNull();
  });

  it('lists a refused side-load with the app that owns its id', async () => {
    refusedMock = [{ id: 'com.hellonexus.owner', name: 'Copy', version: '1.0.0', source: 'local', reason: 'id_collision' }];
    api.fetchDeveloperMode.mockResolvedValue(status({ developerMode: true }));
    render(<DeveloperModeSection serviceOnline />);
    await waitFor(() => expect(screen.getByText('settings.developerMode.refused')).toBeTruthy());
  });

  it('shows the moved-apps notice and dismisses it for good', async () => {
    api.fetchDeveloperMode.mockResolvedValue(status({ movedCount: 2, showMovedNotice: true, moved: [{ id: 'a', name: 'Alpha', version: '1', movedAt: '' }, { id: 'b', name: 'Beta', version: '1', movedAt: '' }] }));
    api.dismissMovedNotice.mockResolvedValue(status({ movedCount: 2 }));
    render(<DeveloperModeSection serviceOnline />);
    await waitFor(() => expect(screen.getByText('settings.developerMode.movedNotice.other')).toBeTruthy());
    expect(screen.getByText(/Alpha/).textContent).toContain('Beta');
    fireEvent.click(screen.getByRole('button', { name: 'dashboard.banner.dismiss' }));
    expect(api.dismissMovedNotice).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('settings.developerMode.movedNotice.other')).toBeNull());
  });
});
