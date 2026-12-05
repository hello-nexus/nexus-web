import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MarketplaceWidget } from './MarketplaceWidget';
import { _resetMarketplaceRegistryForTests, _seedMarketplaceRegistryForTests, loadMarketplaceApps } from '../../../widgets/marketplaceRegistry';
import type { AppInstalledListing } from '../../../widgets/types';
import type { PanelWidget } from '../../types';

const api = vi.hoisted(() => ({ listInstalledApps: vi.fn() }));
vi.mock('../../../widgets/api', () => api);
vi.mock('./SdkMarketplaceWidget', () => ({
  SdkMarketplaceWidget: ({ listing }: { listing: { id: string; version: string } }) =>
    <div data-testid="sdk">{`${listing.id}@${listing.version}`}</div>,
}));

function make(id: string, version = '1.0.0'): AppInstalledListing {
  return {
    id, name: id, version, surfaces: ['dashboard'], runtime: 'sdk', page: false,
    capabilities: {}, sizes: ['2x2'], defaultSize: '2x2', source: 'wingman', preinstalled: false,
  } as unknown as AppInstalledListing;
}

const widgetFor = (id: string) => ({ id: `preview:${id}:`, type: `app:${id}`, size: '2x2', config: {} }) as unknown as PanelWidget;

beforeEach(() => _seedMarketplaceRegistryForTests([make('local.wingman.a'), make('local.wingman.b')]));
afterEach(() => { _resetMarketplaceRegistryForTests(); api.listInstalledApps.mockReset(); });

describe('MarketplaceWidget', () => {
  it('shows only the newly selected widget when the same mount is pointed at another app', () => {
    const { rerender } = render(<MarketplaceWidget widget={widgetFor('local.wingman.a')} />);
    expect(screen.getByTestId('sdk')).toHaveTextContent('local.wingman.a@1.0.0');
    rerender(<MarketplaceWidget widget={widgetFor('local.wingman.b')} />);
    expect(screen.getByTestId('sdk')).toHaveTextContent('local.wingman.b@1.0.0');
  });

  it('shows the new version once the registry reloads after an update', async () => {
    render(<MarketplaceWidget widget={widgetFor('local.wingman.a')} />);
    api.listInstalledApps.mockResolvedValue({ apps: [make('local.wingman.a', '2.0.0'), make('local.wingman.b')], off: [] });
    await act(async () => { await loadMarketplaceApps(); });
    expect(screen.getByTestId('sdk')).toHaveTextContent('local.wingman.a@2.0.0');
  });

  it('shows the off placeholder when a registry load reports the app as off without listing it', async () => {
    _resetMarketplaceRegistryForTests();
    api.listInstalledApps.mockResolvedValue({ apps: [], off: [{ id: 'local.wingman.a', name: 'Off App', version: '1.0.0', source: 'wingman', reason: 'developerMode' }] });
    render(<MarketplaceWidget widget={widgetFor('local.wingman.a')} />);
    expect(await screen.findByText('Off App')).toBeInTheDocument();
  });
});
