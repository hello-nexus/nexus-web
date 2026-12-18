import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../lib/i18n';
import { PairRemoteContent } from './PairRemoteContent';

const fetchBroadcast = vi.fn();
const disarm = vi.fn();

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
    fetchPanelPairBroadcast: () => fetchBroadcast(),
    disarmPanelPhonePairing: () => disarm(),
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

describe('PairRemoteContent pairing disarm', () => {
  beforeEach(() => {
    fetchBroadcast.mockReset();
    disarm.mockReset();
    disarm.mockResolvedValue({ armed: false, expiresAt: 0 });
  });

  it('disarms Wi-Fi pairing when the dialog closes', async () => {
    fetchBroadcast.mockResolvedValue({ mode: 'always', untilUnixSeconds: 0 });
    const view = render(content(true));
    expect(disarm).not.toHaveBeenCalled();

    view.rerender(content(false));
    await waitFor(() => expect(disarm).toHaveBeenCalledTimes(1));
  });

  it('disarms when the dialog unmounts while open', async () => {
    fetchBroadcast.mockResolvedValue({ mode: 'never', untilUnixSeconds: 0 });
    const view = render(content(true));

    view.unmount();
    await waitFor(() => expect(disarm).toHaveBeenCalledTimes(1));
  });

  it('keeps a timed broadcast the user chose armed after the dialog closes', async () => {
    fetchBroadcast.mockResolvedValue({ mode: 'until', untilUnixSeconds: Math.floor(Date.now() / 1000) + 300 });
    const view = render(content(true));

    view.rerender(content(false));
    await waitFor(() => expect(fetchBroadcast).toHaveBeenCalledTimes(2));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(disarm).not.toHaveBeenCalled();
  });

  it('keeps pairing armed when the dialog reopens before the close finishes', async () => {
    let resolveBroadcast: (value: unknown) => void = () => {};
    fetchBroadcast
      .mockResolvedValueOnce({ mode: 'always', untilUnixSeconds: 0 })
      .mockImplementationOnce(() => new Promise(resolve => { resolveBroadcast = resolve; }))
      .mockResolvedValue({ mode: 'always', untilUnixSeconds: 0 });
    const view = render(content(true));

    view.rerender(content(false));
    view.rerender(content(true));
    resolveBroadcast({ mode: 'always', untilUnixSeconds: 0 });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(disarm).not.toHaveBeenCalled();

    view.unmount();
    await waitFor(() => expect(disarm).toHaveBeenCalledTimes(1));
  });
});
