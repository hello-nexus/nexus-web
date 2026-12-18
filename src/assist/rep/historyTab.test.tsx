import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AuthBackend } from '../../api/authBackend';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import { HistoryTab } from './HistoryTab';
import { RepApp } from './RepApp';
import {
  createRepApiClient,
  RepApiError,
  type AssistSessionAuditEntry,
  type AssistSessionAuditPage,
  type AssistSessionHistoryItem,
  type AssistSessionHistoryPage,
  type RepApiClient,
} from './repApi';

function makeHistoryItem(
  overrides: Partial<AssistSessionHistoryItem> = {},
): AssistSessionHistoryItem {
  const sessionId = overrides.sessionId ?? '550e8400-e29b-41d4-a716-446655440001';
  return {
    sessionId,
    brandId: 'ibuypower',
    status: 'ended',
    startedAt: '2026-12-17T15:00:00.000Z',
    activatedAt: '2026-12-17T15:00:15.000Z',
    endedAt: '2026-12-17T15:12:30.000Z',
    durationSec: 750,
    repAccountId: 'acc-rep-1',
    repDisplayName: 'Alex Rivera',
    customerPc: 'Y70 Touch',
    endReason: 'customer_ended',
    auditUrl: `/assist/sessions/${sessionId}/audit`,
    ...overrides,
  };
}

function makeAuditEntry(
  overrides: Partial<AssistSessionAuditEntry> = {},
): AssistSessionAuditEntry {
  return {
    seq: overrides.seq ?? '10',
    eventType: overrides.eventType ?? 'session.claimed',
    actorAccountId: overrides.actorAccountId ?? 'acc-rep-1',
    targetId: overrides.targetId ?? '550e8400-e29b-41d4-a716-446655440001',
    createdAt: overrides.createdAt ?? '2026-12-17T15:00:00.000Z',
    details: overrides.details ?? {},
  };
}

function renderWithI18n(node: React.ReactElement) {
  return render(
    <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
      {node}
    </I18nProvider>,
  );
}

describe('HistoryTab and session history client', () => {
  it('labels declined and lost-connection sessions from endDetail and falls back to endReason', async () => {
    const rows: Array<[Partial<AssistSessionHistoryItem> & Record<string, unknown>, string]> = [
      [{ endReason: 'customer_ended', endDetail: 'declined' }, 'Customer declined'],
      [{ endReason: 'customer_ended', endDetail: 'connection_lost' }, 'Connection lost'],
      [{ endReason: 'rep_ended', endDetail: 'connection_lost' }, 'Connection lost'],
      [{ endReason: 'rep_ended', endDetail: 'something_new' }, 'Rep ended'],
      [{ endReason: 'customer_ended' }, 'Customer ended'],
    ];
    const items = rows.map(([fields], i) =>
      makeHistoryItem({ sessionId: `550e8400-e29b-41d4-a716-44665544030${i}`, ...fields } as Partial<AssistSessionHistoryItem>),
    );
    const api = {
      listSessionHistory: vi.fn().mockResolvedValue({ items, limit: 20, offset: 0, total: items.length, hasMore: false }),
      listSessionAudit: vi.fn(),
    } as unknown as RepApiClient;

    renderWithI18n(<HistoryTab api={api} />);
    await waitFor(() => {
      expect(screen.getByTestId(`history-row-${items[0].sessionId}`)).toBeInTheDocument();
    });
    rows.forEach(([, label], i) => {
      expect(within(screen.getByTestId(`history-row-${items[i].sessionId}`)).getByText(label)).toBeInTheDocument();
    });
  });

  it('calls /assist/sessions/history and /assist/sessions/:id/audit with credentials and safe path checks', async () => {
    const sid = '550e8400-e29b-41d4-a716-446655440010';
    const historyPage: AssistSessionHistoryPage = {
      items: [makeHistoryItem({ sessionId: sid })],
      limit: 20,
      offset: 40,
      total: 41,
      hasMore: false,
    };
    const auditPage: AssistSessionAuditPage = {
      sessionId: sid,
      items: [makeAuditEntry({ targetId: sid })],
      limit: 50,
      offset: 0,
      total: 1,
      hasMore: false,
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(historyPage), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(auditPage), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(auditPage), { status: 200 }));

    const api = createRepApiClient({
      baseUrl: 'https://api.hellonexus.com',
      fetchImpl: fetchMock,
      getToken: async () => 'jwt-token',
    });

    const hist = await api.listSessionHistory(20, 40);
    expect(hist.items).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.hellonexus.com/assist/sessions/history?limit=20&offset=40',
    );
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('omit');

    const auditFromPath = await api.listSessionAudit(`/assist/sessions/${sid}/audit`);
    expect(auditFromPath.items).toHaveLength(1);
    expect(fetchMock.mock.calls[1][0]).toBe(
      `https://api.hellonexus.com/assist/sessions/${sid}/audit?limit=50&offset=0`,
    );

    // Unsafe path (e.g. traversal or foreign URL) is encoded as a sessionId segment instead of followed raw.
    await api.listSessionAudit('https://evil.example/steal');
    expect(fetchMock.mock.calls[2][0]).toBe(
      'https://api.hellonexus.com/assist/sessions/https%3A%2F%2Fevil.example%2Fsteal/audit?limit=50&offset=0',
    );
  });

  it('shows loading state then empty state when no sessions exist', async () => {
    let resolveHistory!: (val: AssistSessionHistoryPage) => void;
    const pending = new Promise<AssistSessionHistoryPage>((resolve) => {
      resolveHistory = resolve;
    });
    const api = {
      listSessionHistory: vi.fn(() => pending),
      listSessionAudit: vi.fn(),
    } as unknown as RepApiClient;

    renderWithI18n(<HistoryTab api={api} />);

    expect(screen.getByTestId('history-loading')).toBeInTheDocument();
    expect(screen.getByText('Loading session history...')).toBeInTheDocument();

    resolveHistory({ items: [], limit: 20, offset: 0, total: 0, hasMore: false });

    await waitFor(() => {
      expect(screen.getByText('No sessions yet')).toBeInTheDocument();
    });
  });

  it('shows error state and recovers on retry', async () => {
    const listSessionHistory = vi
      .fn()
      .mockRejectedValueOnce(new RepApiError(503, 'Service unavailable'))
      .mockResolvedValueOnce({
        items: [makeHistoryItem()],
        limit: 20,
        offset: 0,
        total: 1,
        hasMore: false,
      });
    const api = {
      listSessionHistory,
      listSessionAudit: vi.fn(),
    } as unknown as RepApiClient;

    renderWithI18n(<HistoryTab api={api} />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(screen.getByTestId('history-row-550e8400-e29b-41d4-a716-446655440001')).toBeInTheDocument();
    });
    expect(listSessionHistory).toHaveBeenCalledTimes(2);
  });

  it('renders all 6 end reasons plus active sessions, expands a row to show audit entries, and pages', async () => {
    const items: AssistSessionHistoryItem[] = [
      makeHistoryItem({
        sessionId: '550e8400-e29b-41d4-a716-446655440100',
        status: 'active',
        endedAt: null,
        endReason: null,
        durationSec: 185,
        customerPc: 'Y70 Active',
      }),
      makeHistoryItem({
        sessionId: '550e8400-e29b-41d4-a716-446655440101',
        endReason: 'customer_ended',
        durationSec: 750,
        customerPc: 'PC CustomerEnd',
      }),
      makeHistoryItem({
        sessionId: '550e8400-e29b-41d4-a716-446655440102',
        endReason: 'rep_ended',
        durationSec: 45,
        customerPc: 'PC RepEnd',
      }),
      makeHistoryItem({
        sessionId: '550e8400-e29b-41d4-a716-446655440103',
        endReason: 'idle',
        durationSec: 600,
        customerPc: 'PC Idle',
      }),
      makeHistoryItem({
        sessionId: '550e8400-e29b-41d4-a716-446655440104',
        endReason: 'expired',
        durationSec: 3660,
        customerPc: 'PC Expired',
      }),
      makeHistoryItem({
        sessionId: '550e8400-e29b-41d4-a716-446655440105',
        endReason: 'replaced_by_new_session',
        durationSec: 90,
        customerPc: 'PC Replaced',
      }),
      makeHistoryItem({
        sessionId: '550e8400-e29b-41d4-a716-446655440107',
        endReason: 'revoked',
        durationSec: 30,
        customerPc: 'PC Revoked',
      }),
    ];

    const page2Item = makeHistoryItem({
      sessionId: '550e8400-e29b-41d4-a716-446655440200',
      customerPc: 'Page Two PC',
      endReason: 'customer_ended',
    });

    const listSessionHistory = vi
      .fn()
      .mockResolvedValueOnce({
        items,
        limit: 20,
        offset: 0,
        total: 21,
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [page2Item],
        limit: 20,
        offset: 20,
        total: 21,
        hasMore: false,
      });

    const listSessionAudit = vi.fn().mockResolvedValue({
      sessionId: items[1].sessionId,
      items: [
        makeAuditEntry({
          seq: '14',
          eventType: 'session.claimed',
          actorAccountId: 'acc-rep-1',
          targetId: items[1].sessionId,
        }),
        makeAuditEntry({
          seq: '16',
          eventType: 'session.activated',
          actorAccountId: null,
          targetId: items[1].sessionId,
        }),
        makeAuditEntry({
          seq: '17',
          eventType: 'session.extended',
          actorAccountId: null,
          targetId: items[1].sessionId,
          details: { incrementSec: 1800 },
        }),
        makeAuditEntry({
          seq: '18',
          eventType: 'session.ended',
          actorAccountId: null,
          targetId: items[1].sessionId,
          details: { by: 'device', reason: 'customer_end' },
        }),
        makeAuditEntry({
          seq: '20',
          eventType: 'session.revoked',
          actorAccountId: null,
          targetId: items[1].sessionId,
          details: { reason: 'access_removed' },
        }),
        makeAuditEntry({
          seq: '19',
          eventType: 'session.future_custom_event',
          actorAccountId: 'acc-rep-1',
          targetId: items[1].sessionId,
          details: { reason: 'opaque_code' },
        }),
      ],
      limit: 50,
      offset: 0,
      total: 6,
      hasMore: false,
    });

    const api = {
      listSessionHistory,
      listSessionAudit,
    } as unknown as RepApiClient;

    renderWithI18n(<HistoryTab api={api} />);

    await waitFor(() => {
      expect(screen.getByTestId(`history-row-${items[0].sessionId}`)).toBeInTheDocument();
    });

    // Check labels for active + all 6 end reasons and formatted durations, with no repetition in a row.
    expect(screen.getAllByText('Active')).toHaveLength(1);
    expect(screen.getAllByText('Customer ended')).toHaveLength(1);
    expect(screen.getAllByText('Rep ended')).toHaveLength(1);
    expect(screen.getAllByText('Idle')).toHaveLength(1);
    expect(screen.getAllByText('Expired')).toHaveLength(1);
    expect(screen.getAllByText('Replaced by a new session')).toHaveLength(1);
    expect(screen.getAllByText('Revoked')).toHaveLength(1);
    expect(screen.getByText('12m 30s')).toBeInTheDocument();
    expect(screen.getByText('1h 1m')).toBeInTheDocument();
    expect(screen.getByText('45s')).toBeInTheDocument();

    const row2 = screen.getByTestId(`history-row-${items[1].sessionId}`);
    expect(within(row2).getAllByText('PC CustomerEnd')).toHaveLength(1);
    expect(within(row2).getAllByText('Alex Rivera')).toHaveLength(1);
    expect(within(row2).getAllByText('Customer ended')).toHaveLength(1);
    expect(within(row2).getAllByText('12m 30s')).toHaveLength(1);

    // Clicking anywhere on the row opens the plain-word timeline without raw audit metadata.
    fireEvent.click(within(row2).getByText('12m 30s'));

    await waitFor(() => {
      expect(listSessionAudit).toHaveBeenCalledWith(items[1].auditUrl, 50, 0);
      expect(screen.getByText('Alex Rivera claimed the code')).toBeInTheDocument();
      expect(screen.getByText('Customer allowed')).toBeInTheDocument();
      expect(screen.getByText('Session extended by 30 min')).toBeInTheDocument();
      expect(screen.getByText('Customer ended the session')).toBeInTheDocument();
      expect(screen.getByText('Session updated')).toBeInTheDocument();
      expect(screen.getByText('Session ended because Remote Assist access was removed')).toBeInTheDocument();
    });

    const detailsText = screen.getByTestId(`history-details-${items[1].sessionId}`).textContent ?? '';
    expect(detailsText).not.toContain('session.claimed');
    expect(detailsText).not.toContain('session.ended');
    expect(detailsText).not.toContain('session.future_custom_event');
    expect(detailsText).not.toContain('acc-rep-1');
    expect(detailsText).not.toContain('by=device');
    expect(detailsText).not.toContain('reason=');
    expect(detailsText).not.toContain('#14');

    // Advance to page 2 via Nexus Pager.
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => {
      expect(listSessionHistory).toHaveBeenCalledWith(20, 20);
      expect(screen.getByTestId(`history-row-${page2Item.sessionId}`)).toBeInTheDocument();
    });
  });

  it.each([
    { seeAllSessions: false, tabs: ['Claim', 'History'] },
    { seeAllSessions: true, tabs: ['Claim', 'History', 'Audit'] },
  ])('shows the tabs for seeAllSessions=$seeAllSessions', async ({ seeAllSessions, tabs }) => {
    const authBackend = {
      getAccount: vi.fn(async () => ({ accountId: 'acc-1', email: 'rep@ibp.test' })),
      logout: vi.fn(async () => undefined),
    } as unknown as AuthBackend;
    const item = makeHistoryItem({ customerPc: 'Customer PC' });
    const api = {
      getMe: vi.fn(async () => ({
        accountId: 'acc-1',
        brandId: 'ibuypower',
        brandName: 'iBUYPOWER',
        seeAllSessions,
      })),
      listSessionHistory: vi.fn(async () => ({ items: [item], limit: 20, offset: 0, total: 1, hasMore: false })),
    } as unknown as RepApiClient;

    renderWithI18n(
      <RepApp authBackend={authBackend} apiClient={api} consoleOrigin="https://assist-console.test:18446" />,
    );

    const historyTab = await screen.findByRole('tab', { name: 'History' });
    expect(screen.getAllByRole('tab').map((el) => el.textContent)).toEqual(tabs);
    fireEvent.click(historyTab);
    await waitFor(() => {
      expect(screen.getByTestId(`history-row-${item.sessionId}`)).toBeInTheDocument();
    });
  });
});
