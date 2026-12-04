import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const approveAppConsent = vi.fn();
vi.mock('../../../api/appSources', () => ({ approveAppConsent: (...a: unknown[]) => approveAppConsent(...a) }));
const reload = vi.fn(async () => true);
vi.mock('../../../widgets/marketplaceRegistry', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../widgets/marketplaceRegistry')>()),
  reloadMarketplaceApps: () => reload(),
}));
vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => (params ? `${key}|${JSON.stringify(params)}` : key) }),
}));
vi.mock('./SdkMarketplaceWidget', () => ({ SdkMarketplaceWidget: () => <div>running</div> }));

import { MarketplaceWidget } from './MarketplaceWidget';
import { _resetMarketplaceRegistryForTests, _seedMarketplaceRegistryForTests } from '../../../widgets/marketplaceRegistry';
import { DevErrorOverlay } from './AppPlaceholders';

const widget = { id: 'w1', type: 'app:com.example.dev', size: '2x2', col: 0, row: 0 } as never;
const base = { id: 'com.example.dev', name: 'Dev App', version: '1.0.0', surfaces: [], capabilities: {}, source: 'local', origin: 'local' };

beforeEach(() => { approveAppConsent.mockReset(); reload.mockClear(); });
afterEach(() => { cleanup(); _resetMarketplaceRegistryForTests(); });

describe('MarketplaceWidget stand-ins', () => {
  it('shows the app name and the Developer mode hint for an app that is turned off', () => {
    _seedMarketplaceRegistryForTests([], [{ id: 'com.example.dev', name: 'Dev App', version: '1.0.0', source: 'local', reason: 'developer_mode_off' }]);
    render(<MarketplaceWidget widget={widget} {...({} as object)} />);
    expect(screen.getByText('Dev App')).toBeTruthy();
    expect(screen.getByText('marketplace.off.developerMode')).toBeTruthy();
  });

  it('explains an id collision instead of offering Developer mode', () => {
    _seedMarketplaceRegistryForTests([], [{ id: 'com.example.dev', name: 'Dev App', version: '1.0.0', source: 'local', reason: 'id_collision' }]);
    render(<MarketplaceWidget widget={widget} {...({} as object)} />);
    expect(screen.getByText('marketplace.off.idCollision')).toBeTruthy();
  });

  it('keeps the cell of an app the service does not know, saying it is unavailable', async () => {
    _seedMarketplaceRegistryForTests([], []);
    render(<MarketplaceWidget widget={widget} {...({} as object)} />);
    expect(screen.getByText('marketplace.off.unavailable')).toBeTruthy();
  });

  it('runs an app that needs no approval', () => {
    _seedMarketplaceRegistryForTests([{ ...base, consentRequired: false } as never]);
    render(<MarketplaceWidget widget={widget} {...({} as object)} />);
    expect(screen.getByText('running')).toBeTruthy();
  });

  it('holds an unapproved app behind an Approve button and sends every requested grant', async () => {
    _seedMarketplaceRegistryForTests([{ ...base, consentRequired: true, requestedCapabilities: ['rgb.read', 'net.fetch:api.example.com'] } as never]);
    approveAppConsent.mockResolvedValue({ error: false, msg: '' });
    render(<MarketplaceWidget widget={widget} {...({} as object)} />);
    expect(screen.queryByText('running')).toBeNull();
    expect(screen.getByText('marketplace.consent.needsApproval')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'marketplace.consent.approve' }));
    expect(approveAppConsent).not.toHaveBeenCalled();
    const buttons = screen.getAllByRole('button', { name: 'marketplace.consent.approve' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(approveAppConsent).toHaveBeenCalledWith('com.example.dev', ['rgb.read', 'net.fetch:api.example.com']));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });
});

describe('DevErrorOverlay', () => {
  it('renders the error text and line as plain text', () => {
    render(<DevErrorOverlay name="Dev App" error={{ message: '<img src=x onerror=alert(1)>', line: 7 }} />);
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(screen.getByText(/marketplace.devError.line/)).toBeTruthy();
  });
});
