import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../lib/i18n';
import { PairRemoteContent } from './PairRemoteContent';

const fetchQr = vi.fn();
const release = vi.fn();

vi.mock('../../../api/panel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/panel')>();
  return {
    ...actual,
    fetchPanelPhonePairQr: (holdId?: string) => fetchQr(holdId),
    fetchPanelPhoneSessions: vi.fn().mockResolvedValue({
      connectedCount: 0,
      authorizedCount: 0,
      sessionIdleMs: 86_400_000,
      now: Date.now(),
      sessions: [],
    }),
    fetchPanelRemoteControlState: vi.fn().mockResolvedValue({ enabled: true }),
    fetchPanelPairBroadcast: vi.fn().mockResolvedValue({ mode: 'always', untilUnixSeconds: 0 }),
    releasePanelPhonePairingHold: (holdId: string) => release(holdId),
    fetchPanelRelay: vi.fn().mockResolvedValue({ enabled: false }),
    fetchPanelPublicNetwork: vi.fn().mockResolvedValue({ enabled: true, supported: false, applied: true }),
  };
});

vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: vi.fn(),
}));

vi.mock('../../../hooks/useUiSettings', () => ({
  useUnitPrefs: () => ({ dateFormat: 'mdy', timeFormat: '12h' }),
}));

function content(active: boolean) {
  return (
    <I18nProvider>
      <PairRemoteContent active={active} layout="grid" remoteEnabled={true} onRemoteEnabledChange={vi.fn()} />
    </I18nProvider>
  );
}

describe('PairRemoteContent Wi-Fi pairing hold', () => {
  beforeEach(() => {
    fetchQr.mockReset();
    fetchQr.mockResolvedValue({
      url: 'https://hellonexus.com/r/pair?host=192.168.1.10&port=9443&pair=tok',
      qrDataUrl: 'data:image/svg+xml,<svg/>',
      machineName: 'TestPC',
      ttlSeconds: 60,
      expiresAt: Date.now() + 60_000,
    });
    release.mockReset();
    release.mockResolvedValue({ armed: false, expiresAt: 0 });
  });

  it('arms under a hold id and releases that same id when the dialog closes', async () => {
    const view = render(content(true));
    await waitFor(() => expect(fetchQr).toHaveBeenCalled());
    const hold = fetchQr.mock.calls[0][0] as string;
    expect(hold).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(release).not.toHaveBeenCalled();

    view.rerender(content(false));
    await waitFor(() => expect(release).toHaveBeenCalledWith(hold));
  });

  it('releases its hold when the dialog unmounts while open', async () => {
    const view = render(content(true));
    await waitFor(() => expect(fetchQr).toHaveBeenCalled());
    const hold = fetchQr.mock.calls[0][0] as string;

    view.unmount();
    await waitFor(() => expect(release).toHaveBeenCalledWith(hold));
  });

  it('arms a reopened dialog under a new id, so the earlier release cannot end it', async () => {
    const view = render(content(true));
    await waitFor(() => expect(fetchQr).toHaveBeenCalledTimes(1));
    const first = fetchQr.mock.calls[0][0] as string;

    view.rerender(content(false));
    view.rerender(content(true));
    await waitFor(() => expect(fetchQr).toHaveBeenCalledTimes(2));
    const second = fetchQr.mock.calls[1][0] as string;

    expect(second).not.toBe(first);
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(first);
  });
});
