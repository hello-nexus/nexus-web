import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, History } from 'lucide-react';
import { Badge } from '../../components/common/Badge/Badge';
import { Button } from '../../components/common/Button/Button';
import { EmptyState } from '../../components/common/EmptyState/EmptyState';
import { InfoList } from '../../components/common/InfoList/InfoList';
import { Notice } from '../../components/common/Notice/Notice';
import { Pager } from '../../components/common/Pager/Pager';
import { Spinner } from '../../components/common/Spinner/Spinner';
import { StatusRow } from '../../components/common/StatusRow/StatusRow';
import { useTranslation } from '../../lib/i18n';
import { sanitizeDisplayText } from '../shared/encoding';
import { errorKey } from '../shared/userMessages';
import type {
  AssistSessionAuditEntry,
  AssistSessionHistoryEndReason,
  AssistSessionHistoryItem,
  RepApiClient,
} from './repApi';
import styles from './RepApp.module.scss';

const HISTORY_PAGE_SIZE = 20;
const SESSION_AUDIT_PAGE_SIZE = 50;

type TranslateFn = (key: string, vars?: Record<string, string | number>) => string;

interface SessionAuditState {
  loading: boolean;
  error: string | null;
  entries: AssistSessionAuditEntry[];
  loaded: boolean;
}

function formatTimestamp(iso: string, language: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

function formatDuration(durationSec: number, t: TranslateFn): string {
  const safe = Math.max(0, Math.floor(durationSec));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return t('assist.rep.history.durationHoursMinutes', { h: hours, m: minutes });
  }
  if (minutes > 0) {
    return t('assist.rep.history.durationMinutesSeconds', { m: minutes, s: seconds });
  }
  return t('assist.rep.history.durationSeconds', { s: seconds });
}

function outcomeBadgeColor(item: AssistSessionHistoryItem): string {
  if (item.status === 'active') return 'var(--good)';
  if (item.status === 'claimed') return 'var(--warn)';
  switch (item.endReason) {
    case 'revoked':
      return 'var(--bad)';
    case 'idle':
    case 'replaced_by_new_session':
      return 'var(--warn)';
    default:
      return 'var(--text-dim)';
  }
}

function endReasonLabel(reason: AssistSessionHistoryEndReason, t: TranslateFn): string {
  switch (reason) {
    case 'customer_ended':
      return t('assist.rep.history.endReason.customer_ended');
    case 'rep_ended':
      return t('assist.rep.history.endReason.rep_ended');
    case 'idle':
      return t('assist.rep.history.endReason.idle');
    case 'expired':
      return t('assist.rep.history.endReason.expired');
    case 'replaced_by_new_session':
      return t('assist.rep.history.endReason.replaced_by_new_session');
    case 'revoked':
      return t('assist.rep.history.endReason.revoked');
  }
}

function normalizedDetailString(
  details: Record<string, string | number | boolean> | null | undefined,
  key: string,
): string {
  const raw = details?.[key];
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

/** Maps a session audit event into plain localized words; never exposes raw codes, IDs, or hashes. */
function timelineEventLabel(
  entry: AssistSessionAuditEntry,
  repName: string,
  t: TranslateFn,
): string {
  const hasRep = repName.length > 0;
  const reason = normalizedDetailString(entry.details, 'reason');
  const by = normalizedDetailString(entry.details, 'by');

  switch (entry.eventType) {
    case 'offer.burned':
      return t('assist.rep.history.event.codeBlocked');
    case 'session.claimed':
      return hasRep
        ? t('assist.rep.history.event.claimed', { rep: repName })
        : t('assist.rep.history.event.claimedFallback');
    case 'session.activated':
      return t('assist.rep.history.event.customerAllowed');
    case 'session.extended': {
      const inc = entry.details?.incrementSec;
      if (typeof inc === 'number' && Number.isFinite(inc) && inc > 0) {
        return t('assist.rep.history.event.extendedMinutes', {
          minutes: Math.max(1, Math.round(inc / 60)),
        });
      }
      return t('assist.rep.history.event.extended');
    }
    case 'session.cancelled':
      return hasRep
        ? t('assist.rep.history.event.repCanceled', { rep: repName })
        : t('assist.rep.history.event.repCanceledFallback');
    case 'session.ended':
      switch (reason) {
        case 'customer_end':
        case 'customer_ended':
          return t('assist.rep.history.event.customerEnded');
        case 'identity_declined':
          return t('assist.rep.history.event.customerDenied');
        case 'idle_timeout':
        case 'idle':
          return t('assist.rep.history.event.idleEnded');
        case 'identity_timeout':
        case 'claim_expired':
        case 'bind_expired':
        case 'lease_expired':
        case 'session_ceiling_reached':
        case 'expired':
          return t('assist.rep.history.event.expired');
        case 'rep_end':
        case 'rep_ended':
        case 'rep_cancelled':
          return hasRep
            ? t('assist.rep.history.event.repEnded', { rep: repName })
            : t('assist.rep.history.event.repEndedFallback');
        case 'local_error':
        case 'console_error':
          return t('assist.rep.history.event.connectionError');
        case 'offer_burned':
          return t('assist.rep.history.event.codeBlocked');
        default:
          if (by === 'console') {
            return hasRep
              ? t('assist.rep.history.event.repEnded', { rep: repName })
              : t('assist.rep.history.event.repEndedFallback');
          }
          if (by === 'device') {
            return t('assist.rep.history.event.customerEnded');
          }
          return t('assist.rep.history.event.ended');
      }
    case 'session.revoked':
      switch (reason) {
        case 'superseded_by_new_claim':
        case 'replaced_by_new_session':
          return t('assist.rep.history.event.replaced');
        case 'access_removed':
        case 'eligibility_revoked':
          return t('assist.rep.history.event.accessRemoved');
        default:
          return t('assist.rep.history.event.revoked');
      }
    default:
      return t('assist.rep.history.event.unknown');
  }
}

export function HistoryTab({ api }: { api: RepApiClient }) {
  const { t, language } = useTranslation();
  const [items, setItems] = useState<AssistSessionHistoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [auditBySession, setAuditBySession] = useState<Record<string, SessionAuditState>>({});

  const loadSeqRef = useRef(0);
  const auditSeqRef = useRef<Record<string, number>>({});

  const loadHistory = useCallback(
    async (targetPage: number, clearAuditCache = false) => {
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setError(null);
      if (clearAuditCache) {
        setAuditBySession({});
      }
      try {
        const res = await api.listSessionHistory(
          HISTORY_PAGE_SIZE,
          targetPage * HISTORY_PAGE_SIZE,
        );
        if (seq !== loadSeqRef.current) return;
        setItems(res.items);
        setTotal(res.total);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setError(t(errorKey(err, 'rep')));
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [api, t],
  );

  useEffect(() => {
    void loadHistory(page);
  }, [loadHistory, page]);

  const loadSessionAudit = useCallback(
    async (item: AssistSessionHistoryItem) => {
      const sid = item.sessionId;
      const seq = (auditSeqRef.current[sid] ?? 0) + 1;
      auditSeqRef.current[sid] = seq;
      setAuditBySession((prev) => ({
        ...prev,
        [sid]: {
          loading: true,
          error: null,
          entries: prev[sid]?.entries ?? [],
          loaded: prev[sid]?.loaded ?? false,
        },
      }));
      try {
        const res = await api.listSessionAudit(item.auditUrl, SESSION_AUDIT_PAGE_SIZE, 0);
        if (auditSeqRef.current[sid] !== seq) return;
        setAuditBySession((prev) => ({
          ...prev,
          [sid]: {
            loading: false,
            error: null,
            entries: res.items,
            loaded: true,
          },
        }));
      } catch (err) {
        if (auditSeqRef.current[sid] !== seq) return;
        setAuditBySession((prev) => ({
          ...prev,
          [sid]: {
            loading: false,
            error: t(errorKey(err, 'rep')),
            entries: prev[sid]?.entries ?? [],
            loaded: false,
          },
        }));
      }
    },
    [api, t],
  );

  const toggleRow = (item: AssistSessionHistoryItem) => {
    if (expandedId === item.sessionId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(item.sessionId);
    const existing = auditBySession[item.sessionId];
    if (!existing || (!existing.loaded && !existing.loading)) {
      void loadSessionAudit(item);
    }
  };

  const handleRefresh = () => {
    const activeExpanded = items.find((i) => i.sessionId === expandedId);
    void loadHistory(page, true);
    if (activeExpanded) {
      void loadSessionAudit(activeExpanded);
    }
  };

  const pageCount = Math.ceil(total / HISTORY_PAGE_SIZE);

  return (
    <div className={styles.list}>
      {error && (
        <Notice tone="critical" role="alert">
          <div className={styles.listItemHeader}>
            <span>{error}</span>
            <Button
              type="button"
              size="sm"
              tone="neutral"
              onClick={() => void loadHistory(page)}
            >
              {t('assist.rep.history.retryButton')}
            </Button>
          </div>
        </Notice>
      )}

      <div className={styles.listItemHeader}>
        <h2 className={styles.sectionTitle}>{t('assist.rep.history.heading')}</h2>
        <Button
          type="button"
          size="sm"
          tone="neutral"
          loading={loading}
          onClick={handleRefresh}
        >
          {t('assist.rep.refreshButton')}
        </Button>
      </div>

      {loading && items.length === 0 ? (
        <div className={styles.loadingState} role="status" data-testid="history-loading">
          <Spinner size={24} />
          <span className={styles.subtitle}>{t('assist.rep.history.loading')}</span>
        </div>
      ) : !error && items.length === 0 ? (
        <EmptyState
          icon={<History size={28} />}
          title={t('assist.rep.history.emptyTitle')}
          hint={t('assist.rep.history.emptyHint')}
        />
      ) : items.length > 0 ? (
        <>
          <div className={styles.historyList}>
            {items.map((item) => {
              const isOpen = expandedId === item.sessionId;
              const auditState = auditBySession[item.sessionId];
              const pcName = sanitizeDisplayText(item.customerPc, 160);
              const repName = sanitizeDisplayText(item.repDisplayName, 64);
              const outcomeLabel =
                item.status === 'active'
                  ? t('assist.rep.history.statusActive')
                  : item.status === 'claimed'
                    ? t('assist.rep.history.statusClaimed')
                    : item.endDetail === 'declined'
                      ? t('assist.rep.history.endReason.declined')
                      : item.endDetail === 'connection_lost'
                        ? t('assist.rep.history.endReason.connection_lost')
                        : item.endReason
                          ? endReasonLabel(item.endReason, t)
                          : t('assist.rep.history.endReason.expired');

              return (
                <div
                  key={item.sessionId}
                  className={styles.historyItem}
                  data-testid={`history-row-${item.sessionId}`}
                >
                  <StatusRow
                    icon={isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    name={pcName}
                    subtitle={repName}
                    chip={(
                      <Badge
                        label={outcomeLabel}
                        color={outcomeBadgeColor(item)}
                        uppercase={false}
                      />
                    )}
                    value={formatTimestamp(item.startedAt, language)}
                    note={formatDuration(item.durationSec, t)}
                    selected={isOpen}
                    onSelect={() => toggleRow(item)}
                  />

                  {isOpen && (
                    <div
                      id={`history-details-${item.sessionId}`}
                      className={styles.historyDetails}
                      data-testid={`history-details-${item.sessionId}`}
                    >
                      <InfoList className={styles.historyTimelineList}>
                        <div className={styles.historyTimelineHeading}>
                          {t('assist.rep.history.timelineHeading')}
                        </div>

                        {auditState?.loading ? (
                          <div className={styles.loadingStateInline} role="status">
                            <Spinner size={16} />
                            <span className={styles.subtitle}>
                              {t('assist.rep.history.timelineLoading')}
                            </span>
                          </div>
                        ) : auditState?.error ? (
                          <Notice tone="critical" role="alert">
                            <div className={styles.listItemHeader}>
                              <span>{auditState.error}</span>
                              <Button
                                type="button"
                                size="sm"
                                tone="neutral"
                                onClick={() => void loadSessionAudit(item)}
                              >
                                {t('assist.rep.history.retryButton')}
                              </Button>
                            </div>
                          </Notice>
                        ) : !auditState || auditState.entries.length === 0 ? (
                          <EmptyState compact title={t('assist.rep.history.timelineEmpty')} />
                        ) : (
                          <ol className={styles.historyTimeline}>
                            {auditState.entries.map((ev) => (
                              <li key={ev.seq} className={styles.historyTimelineRow}>
                                <span className={styles.historyTimelineLabel}>
                                  {timelineEventLabel(ev, repName, t)}
                                </span>
                                <span className={styles.historyTimelineTime}>
                                  {formatTimestamp(ev.createdAt, language)}
                                </span>
                              </li>
                            ))}
                          </ol>
                        )}
                      </InfoList>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <Pager
            page={page}
            pageCount={pageCount}
            onPageChange={(nextPage) => {
              setExpandedId(null);
              setPage(nextPage);
            }}
          />
        </>
      ) : null}
    </div>
  );
}
