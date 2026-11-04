import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Send, Trash2 } from 'lucide-react';
import type { ConnectionState } from '../../../hooks/useServiceStatus';
import { useTranslation } from '../../../lib/i18n';
import { useWingmanStatus } from '../../../hooks/useWingmanStatus';
import { getWingmanActivity, subscribeWingmanActivity } from '../../../lib/wingmanActivity';
import { useWingmanAsk } from '../../../hooks/useWingmanAsk';
import { clearWingmanStream, fetchWingmanStream, type WingmanExchange } from '../../../api/wingman';
import { Button } from '../../common/Button/Button';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { Notice } from '../../common/Notice/Notice';
import { Spinner } from '../../common/Spinner/Spinner';
import { TextInput } from '../../common/TextInput/TextInput';
import { useToastSafe } from '../../common/Toast/Toast';
import { ServiceRequired } from '../ServiceRequired';
import { WingmanExchangeView } from './WingmanExchangeView';
import { WingmanPicker } from './WingmanPicker';
import { WingmanSetup } from './WingmanSetup';
import { appendExchange, formatCostUsd, prependOlder, totalCostUsd } from './wingmanUtils';
import styles from './WingmanPage.module.scss';

const LOAD_OLDER_THRESHOLD_PX = 80;
const BUSY_POLL_MS = 3000;

interface WingmanPageProps {
  serviceOnline: boolean;
  connectionState?: ConnectionState;
}

/** The whole Wingman stream: oldest at the top, newest at the bottom, older pages load on scroll up. */
export function WingmanPage({ serviceOnline, connectionState }: WingmanPageProps) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const { status, refresh, setConfig } = useWingmanStatus(serviceOnline);
  const asker = useWingmanAsk();

  const [exchanges, setExchanges] = useState<WingmanExchange[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const scrollerRef = useRef<HTMLDivElement>(null);
  // Bumped by Clear so an older-page fetch that resolves afterwards is dropped.
  const generation = useRef(0);
  const activity = useSyncExternalStore(subscribeWingmanActivity, getWingmanActivity);

  useEffect(() => {
    if (!serviceOnline) return;
    let cancelled = false;
    const gen = generation.current;
    fetchWingmanStream().then((page) => {
      if (cancelled) return;
      if (gen !== generation.current) {
        setLoading(false);
        return;
      }
      if (page) {
        setLoadFailed(false);
        setExchanges((cur) => prependOlder(cur, page.exchanges));
        setHasMore(page.hasMore);
      } else {
        setLoadFailed(true);
      }
      setLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [serviceOnline]);

  const loadOlder = useCallback(async () => {
    const oldest = exchanges[0];
    if (!oldest || !hasMore || loadingOlder) return;
    const gen = generation.current;
    setLoadingOlder(true);
    const page = await fetchWingmanStream(oldest.id).catch(() => null);
    if (gen !== generation.current) return;
    setLoadingOlder(false);
    setOlderFailed(!page);
    if (!page) return;
    const loaded = new Set(exchanges.map((e) => e.id));
    const added = page.exchanges.some((e) => !loaded.has(e.id));
    setExchanges((cur) => prependOlder(cur, page.exchanges));
    setHasMore(added && page.hasMore);
  }, [exchanges, hasMore, loadingOlder]);

  // The stream is column-reverse: scrollTop is 0 at the newest end and negative going up.
  const nearOldestEdge = () => {
    const el = scrollerRef.current;
    return !!el && el.scrollHeight - el.clientHeight + el.scrollTop < LOAD_OLDER_THRESHOLD_PX;
  };

  const onScroll = () => {
    if (nearOldestEdge()) void loadOlder();
  };

  // A first page shorter than the viewport cannot scroll, so fetch further pages until it can.
  useEffect(() => {
    const el = scrollerRef.current;
    if (el && hasMore && !loadingOlder && !olderFailed && el.scrollHeight <= el.clientHeight + LOAD_OLDER_THRESHOLD_PX) void loadOlder();
  }, [exchanges, hasMore, loadingOlder, olderFailed, loadOlder]);

  const catchUp = useCallback(async () => {
    const gen = generation.current;
    const page = await fetchWingmanStream().catch(() => null);
    if (!page || gen !== generation.current) return;
    setLoadFailed(false);
    setExchanges((cur) => page.exchanges.reduce(appendExchange, cur));
  }, []);

  // An ask from any surface (the search bar) ending means the stream has a new exchange.
  const finishedSeen = useRef(activity.finished);
  useEffect(() => {
    if (activity.finished === finishedSeen.current) return;
    finishedSeen.current = activity.finished;
    void catchUp();
    void refresh();
  }, [activity.finished, catchUp, refresh]);

  // Another surface (the search bar) may be mid-ask: poll until it finishes, then pick up its exchange.
  const serviceBusy = status?.busy === true;
  useEffect(() => {
    if (!serviceBusy || asker.state === 'loading') return;
    const id = window.setInterval(() => {
      void refresh().then((next) => { if (next && !next.busy) void catchUp(); });
    }, BUSY_POLL_MS);
    return () => window.clearInterval(id);
  }, [serviceBusy, asker.state, refresh, catchUp]);

  const send = async () => {
    const text = draft.trim();
    if (!text || asker.state === 'loading') return;
    setDraft('');
    const result = await asker.ask(text);
    if (!result) return;
    if (result.kind === 'ok') {
      setExchanges((cur) => appendExchange(cur, result.exchange));
      asker.reset();
    } else if (result.kind === 'busy') {
      setDraft(text);
      asker.reset();
      await refresh();
      return;
    } else {
      await catchUp();
    }
    void refresh();
  };

  const clearStream = async () => {
    setConfirmClear(false);
    generation.current += 1;
    if (await clearWingmanStream()) {
      generation.current += 1;
      setLoadingOlder(false);
      setOlderFailed(false);
      setExchanges([]);
      setHasMore(false);
      asker.reset();
    } else {
      push({ title: t('wingman.clear.error') });
    }
  };

  if (!serviceOnline) {
    return (
      <div className={styles.page}>
        <ServiceRequired page="nexus" state={connectionState} />
      </div>
    );
  }

  const asking = asker.state === 'loading';
  const busy = asker.state === 'busy' || (serviceBusy && !asking);
  const unavailable = status !== null && !status.available;
  const showSetup = !loading && !loadFailed && status !== null && !status.available && exchanges.length === 0 && !asking;
  const inputDisabled = asking || activity.active > 0 || busy || unavailable || status === null;

  return (
    <div className={styles.page}>
      {!showSetup && (
        <div className={styles.header}>
          {status && <WingmanPicker status={status} disabled={asking} onChange={(patch) => { void setConfig(patch); }} />}
          <div className={styles.headerEnd}>
            {exchanges.length > 0 && (
              <span className={styles.totalCost}>{t('wingman.cost.total', { cost: formatCostUsd(totalCostUsd(exchanges)) })}</span>
            )}
            <Button size="sm" icon={<Trash2 size={14} />} onClick={() => setConfirmClear(true)} disabled={asking || exchanges.length === 0}>
              {t('wingman.clear.button')}
            </Button>
          </div>
        </div>
      )}

      {showSetup && status ? (
        <WingmanSetup
          status={status}
          serviceOnline={serviceOnline}
          onLocalReady={() => { void refresh(); }}
          onChooseProvider={(patch) => { void setConfig(patch); }}
        />
      ) : (
        <>
        <div
          className={styles.stream}
          ref={scrollerRef}
          onScroll={onScroll}
          role="log"
          aria-label={t('wingman.stream.label')}
        >
          {asking && asker.question && (
            <article className={styles.exchange}>
              <p className={styles.question}>{asker.question}</p>
              <div className={styles.status} role="status">
                <Spinner size={16} />
                <span>{t('search.ai.thinking')}</span>
              </div>
            </article>
          )}
          {exchanges.slice().reverse().map((exchange) => <WingmanExchangeView key={exchange.id} exchange={exchange} />)}
          {loadingOlder && (
            <div className={styles.status} role="status">
              <Spinner size={14} />
              <span>{t('wingman.loadOlder')}</span>
            </div>
          )}
          {loading && <div className={styles.status}><Spinner size={16} /></div>}
          {loadFailed && <Notice tone="critical" role="alert">{t('wingman.error.load')}</Notice>}
          {!loading && !loadFailed && exchanges.length === 0 && !asking && (
            <EmptyState title={t('wingman.empty')} compact />
          )}
        </div>

        <div className={styles.composer}>
          {busy && <Notice tone="info" role="status">{t('wingman.busy')}</Notice>}
          {asker.state === 'error' && <Notice tone="critical" role="alert">{t('search.ai.error')}</Notice>}
          {unavailable && <Notice tone="warning" role="status">{t('wingman.unavailable')}</Notice>}
          <div className={styles.inputRow}>
            <div className={styles.inputField}>
              <TextInput
                value={draft}
                placeholder={t('wingman.input.placeholder')}
                ariaLabel={t('wingman.input.placeholder')}
                disabled={inputDisabled}
                onInput={setDraft}
                onSubmit={() => { void send(); }}
              />
            </div>
            <Button
              tone="accent"
              icon={<Send size={14} />}
              onClick={() => { void send(); }}
              disabled={inputDisabled || draft.trim() === ''}
            >
              {t('wingman.input.send')}
            </Button>
          </div>
        </div>
        </>
      )}

      <ConfirmModal
        open={confirmClear}
        title={t('wingman.clear.title')}
        message={t('wingman.clear.message')}
        confirmLabel={t('wingman.clear.button')}
        onConfirm={() => { void clearStream(); }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
