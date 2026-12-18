import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../lib/i18n';
import { PairRemoteContent } from './PairRemoteContent';

const fetchPublicNetwork = vi.fn();
const setPublicNetwork = vi.fn();

vi.mock('../../../api/panel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/panel')>();
  return {
    ...actual,
    fetchPanelPhonePairQr: vi.fn().mockResolvedValue({
      url: 'https://hellonexus.com/r/pair?host=192.168.1.10&port=9443&pair=tok',
      qrDataUrl: 'data:image/svg+xml,<svg/>',
      machineName: 'TestPC',
      ttlSeconds: 60,
      expiresAt: Date.now() + 60_000,
    }),
    fetchPanelPhoneSessions: vi.fn().mockResolvedValue({
      connectedCount: 0,
      authorizedCount: 0,
      sessionIdleMs: 86_400_000,
      now: Date.now(),
      sessions: [],
    }),
    fetchPanelRemoteControlState: vi.fn().mockResolvedValue({ enabled: true }),
    fetchPanelPairBroadcast: vi.fn().mockResolvedValue({ mode: 'always', untilUnixSeconds: 0 }),
    fetchPanelRelay: vi.fn().mockResolvedValue({ enabled: false }),
    fetchPanelPublicNetwork: () => fetchPublicNetwork(),
    setPanelPublicNetwork: (enabled: boolean) => setPublicNetwork(enabled),
  };
});

vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: vi.fn(),
}));

vi.mock('../../../hooks/useUiSettings', () => ({
  useUnitPrefs: () => ({ dateFormat: 'mdy', timeFormat: '12h' }),
}));

function renderContent() {
  return render(
    <I18nProvider>
      <PairRemoteContent active layout="grid" remoteEnabled={true} onRemoteEnabledChange={vi.fn()} />
    </I18nProvider>,
  );
}

describe('PairRemoteContent Public network toggle', () => {
  beforeEach(() => {
    fetchPublicNetwork.mockReset();
    setPublicNetwork.mockReset();
  });

  it('hides the toggle when unsupported (macOS/Linux)', async () => {
    fetchPublicNetwork.mockResolvedValue({ enabled: true, supported: false, applied: true });
    renderContent();

    await waitFor(() => expect(fetchPublicNetwork).toHaveBeenCalled());
    expect(screen.queryByText('Allow on Public networks')).toBeNull();
  });

  it('renders On by default on Windows and flips to Off with updated hint', async () => {
    fetchPublicNetwork.mockResolvedValue({ enabled: true, supported: true, applied: true });
    setPublicNetwork.mockResolvedValue({ enabled: false, supported: true, applied: true });
    renderContent();

    const toggle = await screen.findByRole('switch', { name: /Allow on Public networks/i });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/same local subnet/i)).toBeTruthy();

    fireEvent.click(toggle);
    await waitFor(() => expect(setPublicNetwork).toHaveBeenCalledWith(false));
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(screen.getByText(/Blocked on networks Windows marks as Public/i)).toBeTruthy();
  });

  it('rolls back and shows an alert notice when firewall update fails', async () => {
    fetchPublicNetwork.mockResolvedValue({ enabled: true, supported: true, applied: true });
    setPublicNetwork.mockResolvedValue({
      enabled: true,
      supported: true,
      applied: false,
      error: 'firewall-update-failed',
    });
    renderContent();

    const toggle = await screen.findByRole('switch', { name: /Allow on Public networks/i });
    fireEvent.click(toggle);

    await waitFor(() => expect(setPublicNetwork).toHaveBeenCalledWith(false));
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/Windows Firewall/i);
    expect(alert.closest('[data-settings-aside="true"]')).not.toBeNull();
  });
});
