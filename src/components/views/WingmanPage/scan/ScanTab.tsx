import { useMemo, useState } from 'react';
import { CircleMinus, CirclePlus, Flag, ScanSearch, Sparkles, Trash2 } from 'lucide-react';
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
  type ScanFindings, type ScanItem, type ScanMarkKind,
} from '../../../../api/wingmanScan';
import { CleanupPanel } from './CleanupPanel';
import { ScanChangeList } from './ScanChanges';
import { ScanMarked } from './ScanMarked';
import { ScanRow, type ScanRowActions } from './ScanRow';
import {
  changesFor, filterItems, firstScanPending, isNewItem, SCAN_FILTERS, scanCounts, scanPanelState, sortItems, type ScanFilter,
} from './scanUtils';
import { useScanFindings, useScanRun } from './useScanFindings';
import styles from './Scan.module.scss';

type ScanView = 'findings' | 'marked' | 'changes';
const VIEWS: readonly ScanView[] = ['findings', 'marked', 'changes'];

interface ScanTabProps {
  serviceOnline: boolean;
  /** Opens the chat with this question already in the box. */
  onAsk: (prompt: string) => void;
  /** Clock for "new"; the time the tab opened unless a test pins it. */
  nowMs?: number;
}

/** The Scan tab: what runs on this PC, what Wingman thinks of it, and the choices the user has. */
export function ScanTab({ serviceOnline, onAsk, nowMs }: ScanTabProps) {
  const { t, language } = useTranslation();
  const { push } = useToastSafe();
  const { load, refresh } = useScanFindings(serviceOnline);
  const run = useScanRun(serviceOnline && load.kind === 'ok' && load.data.supported, refresh);
  const [view, setView] = useState<ScanView>('findings');
  const [filter, setFilter] = useState<ScanFilter>('attention');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [openedMs] = useState(() => Date.now());
  const now = nowMs ?? openedMs;

  const findings: ScanFindings | null = load.kind === 'ok' ? load.data : null;
  const counts = useMemo(() => (findings ? scanCounts(findings, now) : null), [findings, now]);
  const names = useMemo(() => new Map((findings?.items ?? []).map(i => [i.key, i.name])), [findings]);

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

  const act = async (item: ScanItem, work: () => Promise<boolean>) => {
    setBusyKey(item.key);
    const ok = await work();
    if (!ok) push({ title: t('wingman.scan.actionFailed') });
    await refresh();
    setBusyKey(null);
  };
  const actions: ScanRowActions = {
    mark: (item, mark: ScanMarkKind) => { void act(item, () => putScanMark(item.key, mark)); },
    unmark: item => { void act(item, () => deleteScanMark(item.key)); },
    setStartup: (item, enabled) => { void act(item, () => setScanStartup(item.key, enabled)); },
    uninstall: item => { void act(item, () => uninstallScanItem(item.key)); },
    ask: item => onAsk(t('wingman.scan.askPrompt', { name: item.name })),
  };

  const finishFirstReview = () => { void markFirstScanReviewed().then(() => refresh()); };
  const finishCleanup = () => { setCleaning(false); void refresh(); };
  const baseline = Math.min(...findings.items.map(i => i.firstSeenUtcMs).filter(ms => ms > 0));
  const shown = sortItems(filterItems(findings.items, filter, now));
  const marked = findings.items.filter(i => i.mark !== undefined);
  const filterCount: Record<ScanFilter, number> = {
    attention: counts.flagged,
    all: findings.items.filter(i => i.status === 'present').length,
    bloat: filterItems(findings.items, 'bloat', now).length,
    suspicious: filterItems(findings.items, 'suspicious', now).length,
    new: counts.fresh,
    gone: counts.gone,
    marked: counts.marked,
  };
  const lastScan = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(findings.lastScanUtcMs));

  return (
    <div className={styles.tab}>
      {firstScanPending(findings) && (
        <SettingsSection title={t('wingman.scan.first.title')} ariaLabel={t('wingman.scan.first.title')}>
          <CleanupPanel
            items={findings.items}
            firstScan
            nowMs={now}
            onSkip={finishFirstReview}
            onDone={() => { finishFirstReview(); }}
          />
        </SettingsSection>
      )}
      <SettingsSection title={t('wingman.scan.tab')} ariaLabel={t('wingman.scan.tab')} action={scanButton}>
        <div className={styles.header}>
          <p className={styles.lastScan}>{t('wingman.scan.lastScan', { when: lastScan })}</p>
          <p className={styles.note}>{t('wingman.scan.flaggedHelp')}</p>
          {run.startFailed && <Notice tone="critical" role="alert">{t('wingman.scan.startFailed')}</Notice>}
          <div className={styles.statsHost}>
            <div className={styles.stats}>
              <StatTile clamp icon={<Sparkles size={20} />} value={String(counts.explained)} label={t('wingman.scan.count.explained')} />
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
        {view === 'findings' && cleaning && (
          <CleanupPanel items={findings.items} firstScan={false} nowMs={now} onSkip={() => setCleaning(false)} onDone={finishCleanup} />
        )}
        {view === 'findings' && !cleaning && (
          <div className={styles.findings}>
            <div><Button size="sm" icon={<Trash2 size={14} />} onClick={() => setCleaning(true)}>{t('wingman.scan.cleanup.open')}</Button></div>
            <ChipGroup
              wrap
              ariaLabel={t('wingman.scan.filter.label')}
              activeKey={filter}
              onChange={key => setFilter(SCAN_FILTERS.find(f => f === key) ?? 'attention')}
              options={SCAN_FILTERS.map(f => ({ key: f, label: `${t(`wingman.scan.filter.${f}`)} ${filterCount[f]}` }))}
            />
            {shown.length === 0
              ? <p className={styles.note}>{t(filter === 'attention' ? 'wingman.scan.empty.attention' : 'wingman.scan.empty.filter')}</p>
              : (
                <ul className={styles.list}>
                  {shown.map(item => (
                    <ScanRow
                      key={item.key}
                      item={item}
                      changes={changesFor(findings.changes, item.key)}
                      names={names}
                      fresh={isNewItem(item, baseline, now)}
                      nowMs={now}
                      busy={busyKey === item.key}
                      actions={actions}
                    />
                  ))}
                </ul>
              )}
          </div>
        )}
        {view === 'marked' && (
          <ScanMarked
            items={marked}
            busy={busyKey !== null}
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
