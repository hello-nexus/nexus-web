import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../lib/i18n';
import { PairRemoteContent } from './PairRemoteContent';

const topicCallbacks = new Map<string, (frame: unknown) => void>();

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
    fetchPanelPublicNetwork: vi.fn().mockResolvedValue({ enabled: true, supported: false, applied: true }),
    releasePanelPhonePairingHold: vi.fn().mockResolvedValue({ armed: false, expiresAt: 0 }),
  };
});

vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, enabled: boolean, cb: (frame: unknown) => void) => {
    if (enabled) topicCallbacks.set(topic, cb);
    else topicCallbacks.delete(topic);
  },
}));

vi.mock('../../../hooks/useUiSettings', () => ({
  useUnitPrefs: () => ({ dateFormat: 'mdy', timeFormat: '12h' }),
}));

describe('PairRemoteContent Find on Wi-Fi', () => {
  it('follows a Find on Wi-Fi change pushed by the service, such as one made from a pairing prompt', async () => {
    render(
      <I18nProvider>
        <PairRemoteContent active layout="grid" remoteEnabled={true} onRemoteEnabledChange={vi.fn()} />
      </I18nProvider>,
    );
    expect(await screen.findByText('Phones on this network can discover this system.')).toBeTruthy();

    const push = topicCallbacks.get('panel/phone/pair-broadcast');
    expect(push).toBeDefined();
    act(() => push!({ mode: 'never', untilUnixSeconds: 0 }));

    expect(await screen.findByText('Not visible to phones on your network.')).toBeTruthy();
  });
});
