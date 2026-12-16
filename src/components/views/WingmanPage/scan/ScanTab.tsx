import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BrushCleaning, ScanSearch } from 'lucide-react';
import { ChipGroup } from '../../../common/ChipGroup/ChipGroup';
import { Button } from '../../../common/Button/Button';
import { EmptyState } from '../../../common/EmptyState/EmptyState';
import { Notice } from '../../../common/Notice/Notice';
import { SettingsSection } from '../../../common/SettingsSection/SettingsSection';
import { Spinner } from '../../../common/Spinner/Spinner';
import { useToastSafe } from '../../../common/Toast/Toast';
import { useTranslation } from '../../../../lib/i18n';
import { pluralKey } from '../../../../lib/pluralKey';
import type { Language } from '../../../../lib/settings';
import { useUnitPrefs } from '../../../../hooks/useUiSettings';
import {
  deleteScanMark, markFirstScanReviewed, putScanMark, setScanStartup, uninstallScanItem,
  type ScanActionResult, type ScanFindings, type ScanItem, type ScanMarkKind,
} from '../../../../api/wingmanScan';
import { buildHero, cleanupOutcome } from '../heroModel';
import { makeHomeFormat } from '../homeInsights';
import { StatusHero } from '../StatusHero';
import { CleanupJobView, CleanupPanel } from './CleanupPanel';
import { titleMap } from './itemLabel';
import { ScanChangeList } from './ScanChanges';
import { ScanMarked } from './ScanMarked';
import { ScanRow, type ScanRowActions } from './ScanRow';
import {
  changesFor, codeLine, defaultScanFilter, filterItems, firstScanPending, resolveFilter, SCAN_FILTERS, scanCounts, scanPanelState, sortItems, visibleFilters, type ScanFilter,
} from './scanUtils';
import { useCleanupRun } from './useCleanupRun';
import { clearScanIntent, peekScanIntent, readScanView, scrollParent, writeScanView } from './scanViewMemory';
import { useMarkFindingsSeen } from './useMarkFindingsSeen';
import { useVisitNew } from './useVisitNew';
import { useReadFailureNotice, useScanFindings, useScanRun } from './useScanFindings';
import styles from './Scan.module.scss';

type ScanView = 'findings' | 'marked' | 'changes';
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

/** Tells the service which unseen findings the list on screen shows. Renders nothing. */
function MarkListedSeen({ items, loadedHidden, refresh }: { items: readonly ScanItem[]; loadedHidden: boolean; refresh: () => Promise<void> }) {
  // Memoized by content: the list is a new array every render, the keys only change when the unseen rows do.
  const signature = JSON.stringify(items.filter(i => i.unseen === true && i.status === 'present').map(i => i.key));
  const keys = useMemo(() => JSON.parse(signature) as string[], [signature]);
  useMarkFindingsSeen({ keys, loadedHidden, refresh });
  return null;
}

/** The Scan tab: what runs on this PC, what Wingman thinks of it, and the choices the user has. */
export function ScanTab({ serviceOnline, onAsk, nowMs, askBlocked, askBusy }: ScanTabProps) {
  const { t, language } = useTranslation();
  const { monitoringTempUnit, dateFormat } = useUnitPrefs();
  const { push } = useToastSafe();
  const { load, refresh, refreshQuiet, reload, loadedHidden } = useScanFindings(serviceOnline);
  useReadFailureNotice(() => push({ title: t('wingman.scan.loadFailed') }));
  const run = useScanRun(serviceOnline && load.kind === 'ok' && load.data.supported, refreshQuiet);
  const [saved] = useState(readScanView);
  const [intent] = useState(peekScanIntent);
  const [view, setView] = useState<ScanView>(saved?.view ?? 'findings');
  // Null until the findings arrive: the first chip is picked from what the scan found, then left to the user. Opening from Home's New block asks for New, which falls back to another chip when nothing is new.
  const [filter, setFilter] = useState<ScanFilter | null>(intent === 'new' ? 'new' : saved?.filter ?? null);
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(() => new Set());
  // Items whose uninstaller was launched: kept as waiting until the service reports them gone.
  const [waiting, setWaiting] = useState<ReadonlyMap<string, { since: number; known: boolean }>>(() => new Map());
  const [openedMs] = useState(() => Date.now());
  const now = nowMs ?? openedMs;
  const ago = (ms: number) => makeHomeFormat(language, monitoringTempUnit, dateFormat).ago(ms, now);

  // Keys kept from the clean-up list, hidden at once while the mark is written.
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());
  const loaded = load.kind === 'ok' ? load.data : null;
  const findings: ScanFindings | null = useMemo(
    () => (loaded && kept.size > 0 ? { ...loaded, items: loaded.items.map(i => (kept.has(i.key) && !i.mark ? { ...i, mark: { mark: 'known' as const, markedUtcMs: 0 } } : i)) } : loaded),
    [loaded, kept],
  );
  const counts = useMemo(() => (findings ? scanCounts(findings) : null), [findings]);
  // What was unseen when the tab opened keeps its New tag for the visit, even after showing it has cleared the badge.
  const visitNew = useVisitNew(findings);
  const visitNewKeys = useMemo(() => new Set(visitNew.map(i => i.key)), [visitNew]);
  const recommended = useMemo(() => (findings ? filterItems(findings.items, 'cleanup') : []), [findings]);
  const names = useMemo(() => titleMap(findings?.items ?? [], t), [findings, t]);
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
    // Opening from Home asks for Clean up and beats the remembered view; a newer scan makes the remembered view stale.
    if (intent === 'cleanup' && findings && recommended.length > 0) {
      setView('findings');
      setFilter('cleanup');
      scrollTop.current = 0;
      return;
    }
    if (intent === 'new' && findings && counts && counts.fresh > 0) {
      setView('findings');
      setFilter('new');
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
  }, [ready, saved, intent, findings, recommended, counts]);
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
  // Judged on what the service reports, never on the temporary hide of a Keep still being written.
  const autoReviewed = useRef(false);
  useEffect(() => {
    if (!loaded || !loaded.supported || loaded.lastScanUtcMs === 0 || autoReviewed.current) return;
    if (!firstScanPending(loaded) || filterItems(loaded.items, 'cleanup').length > 0 || loaded.activeCleanupJobId) return;
    autoReviewed.current = true;
    void markFirstScanReviewed().then(() => refreshQuiet());
  }, [loaded, refreshQuiet]);
  // A kept item stays hidden until the service shows its mark (or it is gone), so a read that left earlier cannot bring it back.
  useEffect(() => {
    if (kept.size === 0 || !loaded) return;
    const settled = [...kept].filter(key => { const item = loaded.items.find(i => i.key === key); return !item || item.mark !== undefined || item.status !== 'present'; });
    if (settled.length > 0) setKept(prev => new Set([...prev].filter(k => !settled.includes(k))));
  }, [kept, loaded]);
  // One clean-up job for the whole tab: the first-scan report and the list panel both run through it.
  const cleanup = useCleanupRun(findings?.activeCleanupJobId);

  // The service says a clean-up is already running (started elsewhere): read the findings so the tab adopts that job.
  useEffect(() => {
    if (cleanup.startCode === 'cleanup-running' || cleanup.startCode === 'already-queued') void refreshQuiet();
  }, [cleanup.startCode, refreshQuiet]);

  // An uninstaller the user is still working through: read the findings until the item is gone, and stop waiting after a while.
  useEffect(() => {
    if (waiting.size === 0) return;
    const id = setInterval(() => { void reload(); }, UNINSTALL_POLL_MS);
    return () => clearInterval(id);
  }, [waiting.size, reload]);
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

  const hero = buildHero({ findings, running: run.running, progress: run.progress, cleanup: cleanupOutcome(cleanup.job, cleanup.lost) })!;

  if (state === 'firstRun') {
    return (
      <>
        <StatusHero model={hero} ago={ago} onCheck={run.start} checking={run.running} />
        {run.startFailed && <Notice tone="critical" role="alert">{cleanup.active || findings?.activeCleanupJobId ? codeLine('cleanup-running', t) : t('wingman.scan.startFailed')}</Notice>}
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
    // A failed write already toasted; its follow-up read must not add a second toast.
    await (ok ? refresh() : refreshQuiet());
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

  const keepFromCleanup = (item: ScanItem) => {
    setKept(prev => new Set(prev).add(item.key));
    const release = () => setKept(prev => { const next = new Set(prev); next.delete(item.key); return next; });
    const failed = () => { push({ title: t('wingman.scan.actionFailed') }); release(); };
    void putScanMark(item.key, 'known')
      .then(ok => { if (!ok) { failed(); return undefined; } return refresh(); })
      .catch(failed);
  };
  const finishFirstReview = () => { void markFirstScanReviewed().then(() => refresh()); };
  const jobShown = cleanup.job !== null || cleanup.lost;
  const closeJob = () => {
    cleanup.clear();
    if (firstScanPending(findings)) finishFirstReview();
    else void refresh();
  };
  const cleanupShown = recommended.length > 0 || jobShown;
  const filterCount: Record<ScanFilter, number> = {
    cleanup: recommended.length,
    attention: counts.flagged,
    all: findings.items.filter(i => i.status === 'present').length,
    new: counts.fresh,
    gone: counts.gone,
    marked: counts.marked,
  };
  const visible = visibleFilters(filterCount, cleanupShown);
  const active = resolveFilter(filter ?? defaultScanFilter(findings), visible);
  const shown = sortItems(filterItems(findings.items, active));
  const marked = findings.items.filter(i => i.mark !== undefined);
  const checkedOn = new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(findings.lastScanUtcMs));
  const summary = [
    t(pluralKey('wingman.scan.summary', language as Language, filterCount.all), { count: filterCount.all, date: checkedOn }),
    counts.fresh > 0 ? t('wingman.scan.summary.new', { count: counts.fresh }) : '',
  ].filter(Boolean).join(' ');
  // Showing the findings is what clears the sidebar badge: only the rows listed now, whichever chip is active.
  const listed = view !== 'findings' || jobShown ? [] : active === 'cleanup' ? recommended : shown;
  const goCleanup = () => { setView('findings'); setFilter('cleanup'); };

  return (
    <div className={styles.tab} ref={tabRef}>
      <MarkListedSeen items={listed} loadedHidden={loadedHidden} refresh={refreshQuiet} />
      <StatusHero model={hero} compact ago={ago} showChecked={false} onCleanup={active === 'cleanup' ? undefined : goCleanup} onCheck={run.start} checking={run.running}>
        {hero.kind === 'locked' && askBlocked}
        {hero.kind !== 'checking' && <p className={styles.note}>{summary}</p>}
      </StatusHero>
      {run.startFailed && <Notice tone="critical" role="alert">{cleanup.active || findings?.activeCleanupJobId ? codeLine('cleanup-running', t) : t('wingman.scan.startFailed')}</Notice>}
      <SettingsSection
        title={t(`wingman.scan.view.${view}`)}
        ariaLabel={t(`wingman.scan.view.${view}`)}
        action={view !== 'findings' ? <Button size="sm" onClick={() => setView('findings')}>{t('wingman.scan.back')}</Button> : undefined}
      >
        {view === 'findings' && (
          <div className={styles.findings}>
            <ChipGroup
              wrap
              ariaLabel={t('wingman.scan.filter.label')}
              activeKey={active}
              onChange={key => setFilter(SCAN_FILTERS.find(f => f === key) ?? 'attention')}
              options={visible.map(f => {
                const text = filterCount[f] > 0 ? `${t(`wingman.scan.filter.${f}`)} ${filterCount[f]}` : t(`wingman.scan.filter.${f}`);
                return {
                  key: f,
                  label: f === 'cleanup' ? <span className={styles.cleanupChip}><BrushCleaning size={14} aria-hidden />{text}</span> : text,
                };
              })}
            />
            {jobShown && <CleanupJobView run={cleanup} names={names} onClose={closeJob} hideSummary={hero.kind === 'cleanedPartial'} />}
            {!jobShown && active === 'cleanup' && (
              <CleanupPanel
                items={recommended}
                run={cleanup}
                firstScan={firstScanPending(findings)}
                nowMs={now}
                onKeep={keepFromCleanup}
                scanBusy={run.running}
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
                      nowMs={now}
                      busy={busyKeys.has(item.key)}
                      waiting={waiting.has(item.key)}
                      waitingSince={waiting.get(item.key)?.known ? waiting.get(item.key)?.since : undefined}
                      actions={actions}
                      askBlocked={askBlocked}
                      askBusy={askBusy}
                      checking={run.running}
                      fresh={visitNewKeys.has(item.key)}
                    />
                  ))}
                </ul>
              ))}
            <div className={styles.footerLinks}>
              {counts.marked > 0 && <Button size="sm" tone="ghost" onClick={() => setView('marked')}>{t('wingman.scan.link.kept', { count: counts.marked })}</Button>}
              <Button size="sm" tone="ghost" onClick={() => setView('changes')}>{t('wingman.scan.view.changes')}</Button>
            </div>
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
