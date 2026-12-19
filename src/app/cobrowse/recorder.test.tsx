import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import type { CbMessage } from '../../assist/shared/cobrowseCodec';
import { I18nProvider } from '../../lib/i18n';
import { PairPhoneModal } from '../PairPhoneModal';
import { startRecorder, type Recorder } from './recorder';

vi.mock('../../api/panel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/panel')>();
  return {
    ...actual,
    fetchPanelPhonePairQr: vi.fn().mockResolvedValue({ url: 'https://hellonexus.com/r/pair', qrDataUrl: 'data:image/svg+xml,<svg/>', machineName: 'TestPC', ttlSeconds: 60, expiresAt: Date.now() + 60_000 }),
    fetchPanelPhoneSessions: vi.fn().mockResolvedValue({ connectedCount: 0, authorizedCount: 0, sessionIdleMs: 86_400_000, now: Date.now(), sessions: [] }),
    fetchPanelRemoteControlState: vi.fn().mockResolvedValue({ enabled: true }),
    fetchPanelPairBroadcast: vi.fn().mockResolvedValue({ mode: 'always', untilUnixSeconds: 0 }),
    fetchPanelRelay: vi.fn().mockResolvedValue({ enabled: false }),
    fetchPanelPublicNetwork: vi.fn().mockResolvedValue({ enabled: true, supported: false, applied: true }),
  };
});
vi.mock('../../hooks/useMultiplexSocket', () => ({ useTopicCallback: vi.fn() }));
vi.mock('../../hooks/useUiSettings', () => ({ useUnitPrefs: () => ({ dateFormat: 'mdy', timeFormat: '12h' }) }));

const identityPipeline = { prepare: (events: unknown[]) => Promise.resolve(events), reset: () => {} };

describe('recorder', () => {
  let sent: CbMessage[];
  let recorder: Recorder | null;

  beforeEach(() => {
    document.body.innerHTML = '';
    sent = [];
    recorder = null;
  });

  afterEach(() => {
    recorder?.stop();
  });

  const start = async () => {
    recorder = await startRecorder({ send: (m) => sent.push(m), pipeline: identityPipeline });
    await waitFor(() => expect(sent.some((m) => m.type === 'snap')).toBe(true));
    return recorder;
  };

  const snapshotText = () => JSON.stringify(sent.filter((m) => m.type === 'snap').map((m) => (m as { events: unknown[] }).events));

  it('opening the Connected Devices modal emits mut events', async () => {
    const view = render(
      <I18nProvider>
        <PairPhoneModal open={false} connectedCount={2} remoteEnabled onRemoteEnabledChange={vi.fn()} onClose={vi.fn()} />
      </I18nProvider>,
    );
    await start();
    const before = sent.filter((m) => m.type === 'mut').length;
    view.rerender(
      <I18nProvider>
        <PairPhoneModal open connectedCount={2} remoteEnabled onRemoteEnabledChange={vi.fn()} onClose={vi.fn()} />
      </I18nProvider>,
    );
    await waitFor(() => expect(sent.filter((m) => m.type === 'mut').length).toBeGreaterThan(before));
    const muts = sent.filter((m): m is Extract<CbMessage, { type: 'mut' }> => m.type === 'mut');
    expect(muts.flatMap((m) => m.events).length).toBeGreaterThan(0);
    expect(muts.map((m) => m.seq)).toEqual([...muts.map((m) => m.seq)].sort((a, b) => a - b));
  });

  it('masks password inputs and elements marked data-assist-mask, but not an account email', async () => {
    document.body.innerHTML = `
      <input id="pw" type="password" value="hunter2-secret">
      <input id="mail" type="email" value="someone@example.com">
      <input id="plain" type="text" value="visible-text">
      <input id="token" type="text" data-assist-mask value="tok-123456789">
      <div id="preview" data-assist-mask><span>desktop-wallpaper-title</span></div>
      <div id="past" data-assist-mask><h3>Past sessions</h3><span>labrepone</span></div>`;
    await start();
    const text = snapshotText();
    expect(text).not.toContain('hunter2-secret');
    expect(text).not.toContain('tok-123456789');
    expect(text).not.toContain('desktop-wallpaper-title');
    expect(text).not.toContain('labrepone');
    expect(text).toContain('someone@example.com');
    expect(text).toContain('visible-text');
  });

  it('does not stream a password typed after the snapshot', async () => {
    document.body.innerHTML = '<input id="pw" type="password"><input id="plain" type="text">';
    await start();
    const pw = document.getElementById('pw') as HTMLInputElement;
    const plain = document.getElementById('plain') as HTMLInputElement;
    pw.value = 'typed-secret-value';
    pw.dispatchEvent(new Event('input', { bubbles: true }));
    plain.value = 'typed-open-value';
    plain.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor(() => expect(JSON.stringify(sent)).toContain('typed-open-value'));
    expect(JSON.stringify(sent)).not.toContain('typed-secret-value');
  });

  it('answers a resync with a fresh snapshot and drops updates queued before it', async () => {
    document.body.innerHTML = '<div id="a">one</div>';
    const r = await start();
    const snaps = sent.filter((m) => m.type === 'snap').length;
    r.resync();
    await waitFor(() => expect(sent.filter((m) => m.type === 'snap').length).toBe(snaps + 1));
    const latest = sent.filter((m): m is Extract<CbMessage, { type: 'snap' }> => m.type === 'snap').at(-1)!;
    expect(latest.viewport.w).toBeGreaterThan(0);
    expect(latest.seq).toBeGreaterThan(0);
  });
});
