import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BrushCleaning, CircleMinus, CirclePlus, Flag, ScanSearch } from 'lucide-react';
import { ChipGroup } from '../../../common/ChipGroup/ChipGroup';
import { Button } from '../../../common/Button/Button';
import { EmptyState } from '../../../common/EmptyState/EmptyState';
import { Notice } from '../../../common/Notice/Notice';
import { SettingsSection } from '../../../common/SettingsSection/SettingsSection';
import { Spinner } from '../../../common/Spinner/Spinner';
import { StatTile } from '../../../common/StatTile/StatTile';
import { useToastSafe } from '../../../common/Toast/Toast';
import { useTranslation } from '../../../../lib/i18n';
import {
  deleteScanMark, markFirstScanReviewed, putScanMark, setScanStartup, uninstallScanItem,
  type ScanActionResult, type ScanFindings, type ScanItem, type ScanMarkKind,
} from '../../../../api/wingmanScan';
import { CleanupJobView, CleanupPanel } from './CleanupPanel';
import { ScanChangeList } from './ScanChanges';
import { ScanMarked } from './ScanMarked';
import { ScanRow, type ScanRowActions } from './ScanRow';
import {
  changesFor, codeLine, defaultScanFilter, filterItems, firstScanPending, formatDisk, formatMemory, reclaimableTotals, SCAN_FILTERS, scanCounts, scanPanelState, sortItems, type ScanFilter,
} from './scanUtils';
import { useCleanupRun } from './useCleanupRun';
import { clearScanIntent, peekScanIntent, readScanView, scrollParent, writeScanView } from './scanViewMemory';
import { useScanFindings, useScanRun } from './useScanFindings';
import styles from './Scan.module.scss';

type ScanView = 'findings' | 'marked' | 'changes';
const VIEWS: readonly ScanView[] = ['findings', 'marked', 'changes'];
const UNINSTALL_POLL_MS = 5000;
const UNINSTALL_WAIT_MS = 15 * 60_000;

interface ScanTabProps {
  serviceOnline: boolean;
  /** Opens the main chat. The question and its inline answer are already in its stream, so the box stays empty. */
  onAsk: (prompt: string) => void;
  /** Clock for "new"; the time the tab opened unless a test pins it. */
  nowMs?: number;
  /** What stands in the way of asking Wingman (its gate or enable prompt); shown in the row in place of an answer. */
  askBlocked?: ReactNode;
  /** Another ask is running, so a row cannot start its own. */
  askBusy?: boolean;
}

/** The Scan tab: what runs on this PC, what Wingman thinks of it, and the choices the user has. */
export function ScanTab({ serviceOnline, onAsk, nowMs, askBlocked, askBusy }: ScanTabProps) {
  const { t, language } = useTranslation();
  const { push } = useToastSafe();
  const { load, refresh } = useScanFindings(serviceOnline);
  const run = useScanRun(serviceOnline && load.kind === 'ok' && load.data.supported, refresh);
  const [saved] = useState(readScanView);
  const [intent] = useState(peekScanIntent);
  const [view, setView] = useState<ScanView>(saved?.view ?? 'findings');
  // Null until the findings arrive: the first chip is picked from what the scan found, then left to the user.
  const [filter, setFilter] = useState<ScanFilter | null>(saved?.filter ?? null);
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(() => new Set());
  // Items whose uninstaller was launched: kept as waiting until the service reports them gone.
  const [waiting, setWaiting] = useState<ReadonlyMap<string, { since: number; known: boolean }>>(() => new Map());
  const [openedMs] = useState(() => Date.now());
  const now = nowMs ?? openedMs;

  const findings: ScanFindings | null = load.kind === 'ok' ? load.data : null;
  const counts = useMemo(() => (findings ? scanCounts(findings) : null), [findings]);
  const recommended = useMemo(() => (findings ? filterItems(findings.items, 'cleanup') : []), [findings]);
  const names = useMemo(() => new Map((findings?.items ?? []).map(i => [i.key, i.name])), [findings]);
  useEffect(() => {
    if (filter === null && findings && findings.supported && findings.lastScanUtcMs > 0) setFilter(defaultScanFilter(findings));
  }, [filter, findings]);
  // Remember the view, chip and scroll on the way out, and put the scroll back once the content is on screen.
  const tabRef = useRef<HTMLDivElement>(null);
  const live = useRef({ view, filter, lastScanUtcMs: saved?.lastScanUtcMs ?? 0 });
  live.current = { view, filter, lastScanUtcMs: findings?.lastScanUtcMs ?? live.current.lastScanUtcMs };
  const restored = useRef(false);
  const scrollTop = useRef(saved?.scrollTop ?? 0);
  const ready = load.kind === 'ok';
  useLayoutEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    clearScanIntent();
    // Opening from the Home card asks for Debloat and beats the remembered view; a newer scan makes the remembered view stale.
    if (intent === 'debloat' && findings && recommended.length > 0) {
      setView('findings');
      setFilter('cleanup');
      scrollTop.current = 0;
      return;
    }
    if (saved && findings && saved.lastScanUtcMs !== findings.lastScanUtcMs) {
      setView('findings');
      setFilter(null);
      scrollTop.current = 0;
      return;
    }
    const parent = scrollParent(tabRef.current);
    if (saved && parent) parent.scrollTop = saved.scrollTop;
  }, [ready, saved, intent, findings, recommended]);
  // Scroll events do not bubble, and the scroller is gone by unmount, so the position is tracked as it changes.
  useEffect(() => {
    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof HTMLElement && tabRef.current && target.contains(tabRef.current)) scrollTop.current = target.scrollTop;
    };
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      writeScanView({ ...live.current, scrollTop: scrollTop.current });
    };
  }, []);
  // A first scan with nothing recommended has no report to review: viewing the scan is the review, so Home stops pointing at it.
  const autoReviewed = useRef(false);
  useEffect(() => {
    if (!findings || !findings.supported || findings.lastScanUtcMs === 0 || autoReviewed.current) return;
    if (!firstScanPending(findings) || recommended.length > 0 || findings.activeCleanupJobId) return;
    autoReviewed.current = true;
    void markFirstScanReviewed().then(() => refresh());
  }, [findings, recommended, refresh]);
  // One clean-up job for the whole tab: the first-scan report and the list panel both run through it.
  const cleanup = useCleanupRun(findings?.activeCleanupJobId);

  // The service says a clean-up is already running (started elsewhere): read the findings so the tab adopts that job.
  useEffect(() => {
    if (cleanup.startCode === 'cleanup-running' || cleanup.startCode === 'already-queued') void refresh();
  }, [cleanup.startCode, refresh]);

  // An uninstaller the user is still working through: read the findings until the item is gone, and stop waiting after a while.
  useEffect(() => {
    if (waiting.size === 0) return;
    const id = setInterval(() => { void refresh(); }, UNINSTALL_POLL_MS);
    return () => clearInterval(id);
  }, [waiting.size, refresh]);
  useEffect(() => {
    if (waiting.size === 0 || !findings) return;
    const present = new Set(findings.items.filter(i => i.status === 'present').map(i => i.key));
    const nowMs = Date.now();
    const keep = [...waiting].filter(([key, w]) => present.has(key) && nowMs - w.since < UNINSTALL_WAIT_MS);
    if (keep.length !== waiting.size) setWaiting(new Map(keep));
  }, [findings, waiting]);

  if (load.kind === 'loading') return <div className={styles.center}><Spinner size={18} /></div>;
  if (load.kind === 'unavailable') return <Notice tone="info" role="status">{t('wingman.scan.unavailable')}</Notice>;
  if (load.kind === 'failed' || !findings || !counts) {
    return (
      <Notice tone="critical" role="alert" actions={<Button size="sm" onClick={() => { void refresh(); }}>{t('wingman.scan.retry')}</Button>}>
        {t('wingman.scan.loadFailed')}
      </Notice>
    );
  }

  const state = scanPanelState(findings);
  if (state === 'unsupported') {
    return <EmptyState icon={<ScanSearch size={32} />} title={t('wingman.scan.unsupported.title')} hint={t('wingman.scan.unsupported.hint')} />;
  }

  const scanButton = (
    <Button size="sm" tone="accent" icon={<ScanSearch size={14} />} loading={run.running} onClick={run.start}>
      {run.running ? (run.progress !== null ? t('wingman.scan.runningPct', { percent: `${Math.round(run.progress * 100)}%` }) : t('wingman.scan.running')) : t('wingman.scan.run')}
    </Button>
  );

  if (state === 'firstRun') {
    return (
      <>
        <EmptyState hero icon={<ScanSearch size={32} />} title={t('wingman.scan.firstRun.title')} hint={t('wingman.scan.firstRun.hint')} action={scanButton} />
        {run.startFailed && <Notice tone="critical" role="alert">{t('wingman.scan.startFailed')}</Notice>}
      </>
    );
  }

  const setBusy = (key: string, on: boolean) => setBusyKeys(prev => { const next = new Set(prev); if (on) next.add(key); else next.delete(key); return next; });
  const act = async (item: ScanItem, work: () => Promise<boolean | ScanActionResult>, afterOk?: () => void, onCode?: (code: string) => boolean) => {
    setBusy(item.key, true);
    const result = await work();
    const ok = typeof result === 'boolean' ? result : result.ok;
    const code = typeof result === 'boolean' ? undefined : result.code;
    if (ok) afterOk?.();
    else if (!(code && onCode?.(code))) push({ title: code ? codeLine(code, t) : t('wingman.scan.actionFailed') });
    await refresh();
    setBusy(item.key, false);
  };
  const actions: ScanRowActions = {
    mark: (item, mark: ScanMarkKind) => { void act(item, () => putScanMark(item.key, mark)); },
    unmark: item => { void act(item, () => deleteScanMark(item.key)); },
    setStartup: (item, enabled) => { void act(item, () => setScanStartup(item.key, enabled)); },
    // Its uninstaller still running from an earlier launch is not an error: the row waits for it, start time unknown.
    uninstall: item => {
      void act(item, () => uninstallScanItem(item.key), () => setWaiting(prev => new Map(prev).set(item.key, { since: Date.now(), known: true })), code => {
        if (code !== 'uninstaller-running') return false;
        setWaiting(prev => (prev.has(item.key) ? prev : new Map(prev).set(item.key, { since: Date.now(), known: false })));
        return true;
      });
    },
    continueInChat: () => onAsk(''),
  };

  const finishFirstReview = () => { void markFirstScanReviewed().then(() => refresh()); };
  const jobShown = cleanup.job !== null || cleanup.lost;
  const closeJob = () => {
    cleanup.clear();
    if (firstScanPending(findings)) finishFirstReview();
    else void refresh();
  };
  const debloatShown = recommended.length > 0 || jobShown;
  // Debloat leaves the row once nothing is recommended any more; the row then falls back to what needs attention.
  const picked = filter ?? defaultScanFilter(findings);
  const active: ScanFilter = picked === 'cleanup' && !debloatShown ? 'attention' : picked;
  const reclaim = reclaimableTotals(findings.items);
  const shown = sortItems(filterItems(findings.items, active));
  const marked = findings.items.filter(i => i.mark !== undefined);
  const filterCount: Record<ScanFilter, number> = {
    cleanup: recommended.length,
    attention: counts.flagged,
    all: findings.items.filter(i => i.status === 'present').length,
    bloat: filterItems(findings.items, 'bloat').length,
    suspicious: filterItems(findings.items, 'suspicious').length,
    new: counts.fresh,
    gone: counts.gone,
    marked: counts.marked,
  };
  const lastScan = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(findings.lastScanUtcMs));

  return (
    <div className={styles.tab} ref={tabRef}>
      <SettingsSection title={t('wingman.scan.tab')} ariaLabel={t('wingman.scan.tab')} action={scanButton}>
        <div className={styles.header}>
          <p className={styles.lastScan}>{t('wingman.scan.lastScan', { when: lastScan })}</p>
          <p className={styles.note}>{t('wingman.scan.flaggedHelp')}</p>
          {reclaim && (
            <div className={styles.debloat}>
              <BrushCleaning size={28} className={styles.debloatIcon} aria-hidden />
              <div className={styles.debloatText}>
                <p className={styles.lastScan}>{t('wingman.scan.first.headline', { count: reclaim.count })}</p>
                <p className={styles.note}>
                  {reclaim.diskKnown
                    ? t('wingman.scan.first.estimate', { mem: formatMemory(reclaim.memMb, language), disk: formatDisk(reclaim.diskMb, language), startup: reclaim.startupItems })
                    : t('wingman.scan.first.estimateNoDisk', { mem: formatMemory(reclaim.memMb, language), startup: reclaim.startupItems })}
                </p>
              </div>
              <Button size="sm" tone="accent" icon={<BrushCleaning size={14} />} disabled={cleanup.active} onClick={() => { setView('findings'); setFilter('cleanup'); }}>{t('wingman.scan.debloat.now')}</Button>
            </div>
          )}
          {run.startFailed && <Notice tone="critical" role="alert">{t('wingman.scan.startFailed')}</Notice>}
          <div className={styles.statsHost}>
            <div className={styles.stats}>
              <StatTile clamp icon={<ScanSearch size={20} />} value={String(filterCount.all)} label={t('wingman.scan.count.scanned')} onClick={() => { setView('findings'); setFilter('all'); }} />
              <StatTile clamp icon={<Flag size={20} />} value={String(counts.flagged)} label={t('wingman.scan.count.flagged')} onClick={() => { setView('findings'); setFilter('attention'); }} />
              <StatTile clamp icon={<CirclePlus size={20} />} value={String(counts.fresh)} label={t('wingman.scan.count.new')} onClick={() => { setView('findings'); setFilter('new'); }} />
              <StatTile clamp icon={<CircleMinus size={20} />} value={String(counts.gone)} label={t('wingman.scan.count.gone')} onClick={() => { setView('findings'); setFilter('gone'); }} />
            </div>
          </div>
        </div>
      </SettingsSection>
      <SettingsSection
        title={t(`wingman.scan.view.${view}`)}
        ariaLabel={t(`wingman.scan.view.${view}`)}
        action={(
          <ChipGroup
            ariaLabel={t('wingman.scan.view.label')}
            activeKey={view}
            onChange={key => setView(VIEWS.find(v => v === key) ?? 'findings')}
            options={VIEWS.map(v => ({ key: v, label: t(`wingman.scan.view.${v}`) }))}
          />
        )}
      >
        {view === 'findings' && (
          <div className={styles.findings}>
            <ChipGroup
              wrap
              ariaLabel={t('wingman.scan.filter.label')}
              activeKey={active}
              onChange={key => setFilter(SCAN_FILTERS.find(f => f === key) ?? 'attention')}
              options={SCAN_FILTERS.filter(f => f !== 'cleanup' || debloatShown).map(f => ({
                key: f,
                label: f === 'cleanup'
                  ? <span className={styles.debloatChip}><BrushCleaning size={14} aria-hidden />{`${t('wingman.scan.filter.cleanup')} ${filterCount[f]}`}</span>
                  : `${t(`wingman.scan.filter.${f}`)} ${filterCount[f]}`,
              }))}
            />
            {jobShown && <CleanupJobView run={cleanup} names={names} onClose={closeJob} />}
            {!jobShown && active === 'cleanup' && (
              <CleanupPanel
                items={recommended}
                run={cleanup}
                firstScan={firstScanPending(findings)}
                summary={false}
                nowMs={now}
                onSkip={() => { if (firstScanPending(findings)) finishFirstReview(); setFilter('attention'); }}
              />
            )}
            {active !== 'cleanup' && (shown.length === 0
              ? <p className={styles.note}>{t(active === 'attention' ? 'wingman.scan.empty.attention' : 'wingman.scan.empty.filter')}</p>
              : (
                <ul className={styles.list}>
                  {shown.map(item => (
                    <ScanRow
                      key={item.key}
                      item={item}
                      changes={changesFor(findings.changes, item.key)}
                      names={names}
                      fresh={item.isNew}
                      nowMs={now}
                      busy={busyKeys.has(item.key)}
                      waiting={waiting.has(item.key)}
                      waitingSince={waiting.get(item.key)?.known ? waiting.get(item.key)?.since : undefined}
                      actions={actions}
                      askBlocked={askBlocked}
                      askBusy={askBusy}
                    />
                  ))}
                </ul>
              ))}
          </div>
        )}
        {view === 'marked' && (
          <ScanMarked
            items={marked}
            busy={busyKeys.size > 0}
            onUnmark={actions.unmark}
            onNote={(item, note) => { if (item.mark) void act(item, () => putScanMark(item.key, item.mark!.mark, note || undefined)); }}
          />
        )}
        {view === 'changes' && (
          findings.changes.length === 0
            ? <p className={styles.note}>{t('wingman.scan.changes.empty')}</p>
            : <ScanChangeList changes={changesFor(findings.changes)} names={names} />
        )}
      </SettingsSection>
    </div>
  );
}
