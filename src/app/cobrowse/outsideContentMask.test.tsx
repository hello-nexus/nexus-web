import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { CbMessage } from '../../assist/shared/cobrowseCodec';
import type { ClipboardHistoryPayload } from '../../api/clipboardHistory';
import { startRecorder, type Recorder } from './recorder';

const service = vi.hoisted(() => ({ history: null as unknown, events: [] as unknown[] }));
vi.mock('../../api/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/service')>()),
  fetchService: (path: string) => Promise.resolve(path === '/clipboard/history' ? service.history : null),
  fetchServiceBlob: () => Promise.resolve(new Blob(['x'])),
  pingService: () => Promise.resolve({ machineName: 'Test-PC' }),
}));
vi.mock('../../hooks/useCalendar', () => ({
  useCalendarSources: () => ({
    sources: [{ id: 'work', kind: 'ics', name: 'Work', color: '#8b7cff', host: null, lastSyncedAt: null, status: 'ok', error: null }],
    loaded: true,
  }),
  useCalendarEvents: () => ({ events: service.events, syncedAt: null, loaded: true, truncated: false }),
  useCalendarSettings: () => ({ settings: { refreshMinutes: 15, lastSyncedAt: null, syncing: false }, setRefreshMinutes: vi.fn(), refreshNow: vi.fn() }),
  useCalendarMutations: () => ({ add: vi.fn(), remove: vi.fn(), update: vi.fn() }),
}));

import { ToastProvider } from '../../components/common/Toast/Toast';
import { MultiplexContext, type MultiplexContextValue } from '../../hooks/useMultiplexSocket';
import { CalendarWidget } from '../../panel/widgets/calendar/CalendarWidget';
import { normalizeEvent } from '../../panel/widgets/calendar/calendarEvents';
import { timedEvent, allDayEvent } from '../../panel/widgets/calendar/calendarPreviewData';
import { CalendarPage } from '../../panel/widgets/calendar/page/CalendarPage';
import { ClipboardWidget } from '../../panel/widgets/clipboard/ClipboardWidget';
import { TransferWidget } from '../../panel/widgets/transfer/TransferWidget';
import type { PanelWidget } from '../../panel/types';
import { TransferToasts } from '../TransferToasts';

const listeners = new Map<string, (data: unknown) => void>();
const multiplex = {
  subscribe: (topic: string, cb: (data: unknown) => void) => { listeners.set(topic, cb); },
  unsubscribe: (topic: string) => { listeners.delete(topic); },
  connected: true,
  transport: 'lan',
  remoteDisabled: false,
} as unknown as MultiplexContextValue;

/** The page the rep sees; the marker proves the widget's surroundings do reach the rep. */
function Page({ marker, children }: { marker: string; children: ReactNode }) {
  return (
    <MultiplexContext.Provider value={multiplex}>
      <ToastProvider><p>{marker}</p>{children}</ToastProvider>
    </MultiplexContext.Provider>
  );
}

describe('content from outside Nexus in the mirrored page', () => {
  let sent: CbMessage[];
  let recorder: Recorder;
  const stream = () => JSON.stringify(sent);

  beforeEach(async () => {
    document.body.innerHTML = '';
    listeners.clear();
    URL.createObjectURL = vi.fn(() => 'blob:clipboard-thumb-secret');
    URL.revokeObjectURL = vi.fn();
    sent = [];
    recorder = await startRecorder({
      send: (m) => sent.push(m),
      pipeline: { prepare: (events: unknown[]) => Promise.resolve(events), reset: () => {} },
    });
    await waitFor(() => expect(sent.some((m) => m.type === 'snap')).toBe(true));
  });

  afterEach(() => {
    recorder.stop();
    cleanup();
  });

  /** Checks the live updates, then a fresh snapshot, for every secret. */
  const expectHidden = async (marker: string, secrets: string[]) => {
    await waitFor(() => expect(stream()).toContain(marker));
    const snaps = sent.filter((m) => m.type === 'snap').length;
    recorder.resync();
    await waitFor(() => expect(sent.filter((m) => m.type === 'snap').length).toBe(snaps + 1));
    expect(JSON.stringify(sent.at(-1))).toContain(marker);
    for (const secret of secrets) expect(stream()).not.toContain(secret);
  };

  const history = (items: ClipboardHistoryPayload['items']): ClipboardHistoryPayload => ({ supported: true, paused: false, items });
  const copiedAt = new Date().toISOString();

  it.each(['2x2', '2x4', '4x2', '4x4'] as const)('a rep adding the %s Clipboard widget sees none of the history', async (size) => {
    service.history = history([
      { id: 'a', kind: 'text', copiedAt, text: 'copied-password-123', available: true },
      { id: 'b', kind: 'image', copiedAt, available: true, image: { width: 1234, height: 987, tooLarge: false } },
      { id: 'c', kind: 'files', copiedAt, available: true, files: [{ name: 'payslip-secret.pdf', path: 'C:/secret-dir/payslip-secret.pdf', exists: true }] },
    ]);
    const widget: PanelWidget = { id: 'w1', type: 'clipboard', size, col: 0, row: 0 };
    const view = render(<Page marker="before-add">{null}</Page>);
    view.rerender(<Page marker="after-add"><ClipboardWidget widget={widget} /></Page>);
    await screen.findByText('copied-password-123');

    // A copy made while the rep is watching arrives as an update.
    act(() => listeners.get('clipboard-history')?.(history([
      { id: 'd', kind: 'text', copiedAt, text: 'one-time-code-778899', available: true },
      { id: 'b', kind: 'image', copiedAt, available: true, image: { width: 1234, height: 987, tooLarge: false } },
    ])));
    await screen.findByText('one-time-code-778899');
    await expectHidden('after-add', [
      'copied-password-123', 'one-time-code-778899', 'payslip-secret', 'secret-dir', 'clipboard-thumb-secret',
    ]);
  });

  describe('calendar', () => {
    const day = new Date();
    const at = (h: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h).getTime();
    const SECRETS = ['Oncology visit', 'Ward 9', 'Surgery day', 'Bring scan', 'portal.example'];

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(at(8));
      service.events = [
        { ...normalizeEvent(timedEvent('1', 'work', 'Oncology visit', at(9), at(10), 'Ward 9')), notes: 'Bring scan https://portal.example/x' },
        normalizeEvent(allDayEvent('2', 'work', 'Surgery day', at(12) + 86_400_000, at(12) + 86_400_000, 'Ward 9')),
        normalizeEvent(timedEvent('3', 'work', 'Oncology visit', at(9) + 86_400_000, at(10) + 86_400_000, 'Ward 9')),
      ];
    });
    afterEach(() => vi.useRealTimers());

    it.each([
      ['2x2', false], ['2x2round', false], ['2x4', false], ['4x2', false], ['4x4', false], ['4x4', true],
    ] as const)('hides event text in the %s widget (grid %s)', async (size, showGrid) => {
      const widget: PanelWidget = { id: 'w1', type: 'calendar', size, col: 0, row: 0, config: { showGrid, showEvents: true } };
      const { container } = render(<Page marker="calendar-tile"><CalendarWidget widget={widget} /></Page>);
      await waitFor(() => expect(container.textContent).toContain('Oncology visit'));
      await expectHidden('calendar-tile', SECRETS);
    });

    it.each(['day', 'week', 'month', 'list'])('hides event text on the %s page and in the event popover', async (tab) => {
      render(<Page marker="calendar-page"><CalendarPage tab={tab} /></Page>);
      const chips = await screen.findAllByRole('button', { name: 'Oncology visit' });
      fireEvent.click(chips[0]);
      expect((await screen.findByRole('dialog')).textContent).toContain('Bring scan');
      await expectHidden('calendar-page', SECRETS);
    });

    it('hides a private calendar link being added', async () => {
      render(<Page marker="calendar-add"><CalendarPage tab="settings" /></Page>);
      fireEvent.click(await screen.findByRole('button', { name: /calendar\.add|Add calendar/i }));
      const field = await screen.findByPlaceholderText(/^https?:|^webcal:/);
      (field as HTMLInputElement).value = 'https://cal.example/private-abcdef/basic.ics';
      fireEvent.input(field);
      await expectHidden('calendar-add', ['private-abcdef']);
    });
  });

  it('hides text pasted for a phone transfer and the name of a received file', async () => {
    const widget: PanelWidget = { id: 'w1', type: 'transfer', size: '4x2', col: 0, row: 0 };
    render(<Page marker="transfer-page"><TransferWidget widget={widget} /><TransferToasts /></Page>);
    fireEvent.click(await screen.findByRole('button', { name: /transfer\.clipboard/ }));
    const box = await screen.findByRole('textbox');
    fireEvent.change(box, { target: { value: 'pasted-secret-text' } });
    act(() => [...listeners.entries()].find(([topic]) => topic.includes('transfer'))?.[1]({ kind: 'file', from: 'Phone', name: 'passport-scan.jpg', inbox: 'C:/Inbox' }));
    await screen.findByRole('status');
    await expectHidden('transfer-page', ['pasted-secret-text', 'passport-scan']);
  });
});
