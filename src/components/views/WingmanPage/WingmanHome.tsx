import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Notice } from '../../common/Notice/Notice';
import { Button } from '../../common/Button/Button';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { StatTile } from '../../common/StatTile/StatTile';
import { useToastSafe } from '../../common/Toast/Toast';
import { useTranslation } from '../../../lib/i18n';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useCommandPaletteOptional } from '../../../search/CommandPaletteContext';
import { putScanMark, type ScanItem } from '../../../api/wingmanScan';
import { buildHomeCards, exampleContext, makeHomeFormat } from './homeInsights';
import { homeExamples, homeSuggestions, shortenNameParams, type HomeExampleGroup } from './homeSummary';
import { homeOpenArgs, type HomeTarget } from './homeTargets';
import { openDestination } from './wingmanDestinations';
import { useHomeInputs } from './useHomeInputs';
import { useHandledEvents } from './useHandledEvents';
import { buildHandledFeed, handledCount, handledInRange, HANDLED_DAYS, HANDLED_FEED_COUNT } from './handled';
import { buildCheckup, type CheckupRow } from './homeCheckup';
import { buildHero, cleanupOutcome } from './heroModel';
import { titleMap } from './scan/itemLabel';
import { giveItems } from './StatusHero';
import { HomeCheckup } from './home/HomeCheckup';
import { HomeRecommendations } from './home/HomeRecommendations';
import { HomeNewFindings } from './home/HomeNewFindings';
import { HomeHandled } from './home/HomeHandled';
import { HomeAsk } from './home/HomeAsk';
import { useReadFailureNotice, useScanFindings, useScanRun } from './scan/useScanFindings';
import { useCleanupRun } from './scan/useCleanupRun';
import { useMarkFindingsSeen } from './scan/useMarkFindingsSeen';
import { useVisitNew } from './scan/useVisitNew';
import { codeLine, formatDisk, formatMemory, scanHomeFacts, seenTracked, topRecommended, unseenFlaggedItems } from './scan/scanUtils';
import styles from './home/Home.module.scss';

const RECOMMENDED_SHOWN = 3;
const NEW_SHOWN = 3;

interface WingmanHomeProps {
  serviceOnline: boolean;
  /** The Wingman Pro blocked state, shown above the question box; the checkup needs no Wingman Pro and stays. */
  blocked?: ReactNode;
  /** Examples cannot run now (Wingman Pro blocked, or an ask is running). */
  disabled: boolean;
  onRun: (prompt: string, group: HomeExampleGroup) => void;
  /** Opens the Scan tab on its clean-up view; without it the scan lines are informational. */
  onOpenScan?: () => void;
  /** Opens the Scan tab on its New chip. */
  onOpenScanNew?: () => void;
}

/** Wingman Pro landing tab: a verdict on this PC, what Wingman found and did, and a way to ask, all read from this PC with no AI call. */
export function WingmanHome({ serviceOnline, blocked, disabled, onRun, onOpenScan, onOpenScanNew }: WingmanHomeProps) {
  const { t, language } = useTranslation();
  const { push } = useToastSafe();
  const { monitoringTempUnit, dateFormat } = useUnitPrefs();
  const host = useCommandPaletteOptional()?.host ?? null;
  const inputs = useHomeInputs(serviceOnline);
  const handledInputs = useHandledEvents(serviceOnline);
  const { load, refresh, refreshQuiet, loadedHidden } = useScanFindings(serviceOnline);
  useReadFailureNotice(() => push({ title: t('wingman.scan.loadFailed') }));
  const findings = load.kind === 'ok' ? load.data : null;
  const run = useScanRun(serviceOnline && findings !== null && findings.supported, refreshQuiet);
  const cleanup = useCleanupRun(findings?.activeCleanupJobId);
  const [keeping, setKeeping] = useState<ReadonlySet<string>>(() => new Set());
  const [cardsOpen, setCardsOpen] = useState(false);
  const [openedMs] = useState(() => Date.now());

  const fmt = useMemo(() => makeHomeFormat(language, monitoringTempUnit, dateFormat), [language, monitoringTempUnit, dateFormat]);
  const cards = useMemo(() => buildHomeCards(inputs, fmt), [inputs, fmt]);
  const examples = useMemo(() => homeExamples(exampleContext(inputs)), [inputs]);
  const suggestions = useMemo(() => homeSuggestions(examples), [examples]);

  // The list of new ones stays for this visit, even after showing them has cleared the sidebar badge.
  const visitNew = useVisitNew(findings);
  const checkup = useMemo(() => buildCheckup(findings, inputs, run.running, visitNew.length), [findings, inputs, run.running, visitNew.length]);
  const source: 'ready' | 'loading' | 'offline' | 'failed' | 'unsupported' = !serviceOnline ? 'offline'
    : load.kind === 'loading' ? 'loading'
      : load.kind === 'failed' ? 'failed'
        : load.kind === 'unavailable' || (findings !== null && !findings.supported) ? 'unsupported'
          : 'ready';
  const hero = useMemo(
    () => buildHero({ findings, running: run.running, progress: run.progress, cleanup: cleanupOutcome(cleanup.job, cleanup.lost) }),
    [findings, run.running, run.progress, cleanup.job, cleanup.lost],
  );
  // The service says a clean-up is already running (started elsewhere): read the findings so this page adopts that job.
  useEffect(() => {
    if (cleanup.startCode === 'cleanup-running' || cleanup.startCode === 'already-queued') void refreshQuiet();
  }, [cleanup.startCode, refreshQuiet]);

  // The section intro follows the clean-up on screen, never the scan verdict: a result with nothing done carries no "gives you back".
  const jobShown = cleanup.job !== null || cleanup.lost;
  const introKind = jobShown ? (hero?.kind === 'cleaned' || hero?.kind === 'cleanedPartial' ? hero.kind : null) : (hero?.kind === 'attention' ? 'attention' : null);
  const introGives = useMemo(() => (hero && introKind ? giveItems(hero.gives, language, t) : []), [hero, introKind, language, t]);
  const introUndo = introKind === 'attention' && hero ? hero.undo : null;
  const checkedLine = findings !== null && findings.supported && findings.lastScanUtcMs > 0 && hero?.kind !== 'locked' ? t('wingman.hero.checked', { when: fmt.ago(findings.lastScanUtcMs, openedMs) }) : null;
  const canCheck = source === 'ready' && findings !== null && findings.supported && hero?.kind !== 'locked' && !cleanup.active;
  const checkAction = canCheck
    ? (findings.lastScanUtcMs === 0
      ? <Button size="sm" tone="accent" loading={run.running} onClick={run.start}>{t('wingman.hero.never.button')}</Button>
      : <Button size="sm" loading={run.running} onClick={run.start}>{t('wingman.hero.again')}</Button>)
    : undefined;
  const status = source === 'offline'
    ? <Notice tone="info" role="status">{t('wingman.hero.offline.title')}. {t('wingman.hero.offline.sub')}</Notice>
    : source === 'failed'
      ? <Notice tone="warning" role="status" actions={<Button size="sm" onClick={() => { void refresh(); }}>{t('wingman.scan.retry')}</Button>}>{t('wingman.hero.failed.title')}. {t('wingman.hero.failed.sub')}</Notice>
      : run.startFailed ? <Notice tone="critical" role="alert">{cleanup.active || findings?.activeCleanupJobId ? codeLine('cleanup-running', t) : t('wingman.scan.startFailed')}</Notice> : undefined;

  const handledNow = handledInputs.nowMs;
  const inRange = useMemo(() => handledInRange(handledInputs.events, handledNow, HANDLED_DAYS), [handledInputs.events, handledNow]);
  const feed = useMemo(() => buildHandledFeed(inRange, fmt, HANDLED_FEED_COUNT), [inRange, fmt]);
  const handledTotal = useMemo(() => handledCount(inRange), [inRange]);

  const facts = useMemo(() => (findings && findings.supported && findings.lastScanUtcMs > 0 ? scanHomeFacts(findings) : null), [findings]);
  const reclaimed = !facts ? ''
    : facts.reclaimedDiskMb !== null && facts.reclaimedMemMb !== null
      ? t('wingman.home.scan.freedBoth', { disk: formatDisk(facts.reclaimedDiskMb, language), mem: formatMemory(facts.reclaimedMemMb, language) })
      : facts.reclaimedDiskMb !== null
        ? t('wingman.home.scan.freedDisk', { disk: formatDisk(facts.reclaimedDiskMb, language) })
        : facts.reclaimedMemMb !== null
          ? t('wingman.home.scan.freedMem', { mem: formatMemory(facts.reclaimedMemMb, language) })
          : '';

  const recommended = useMemo(() => (findings ? topRecommended(findings.items, RECOMMENDED_SHOWN) : []), [findings]);
  const recommendedKeys = useMemo(() => new Set(recommended.map(i => i.key)), [recommended]);
  const visitNewKeys = useMemo(() => new Set(visitNew.map(i => i.key)), [visitNew]);
  // An item the recommendations already show is marked new there and left out of the new block, so it appears once.
  const newOnly = useMemo(() => visitNew.filter(i => !recommendedKeys.has(i.key)), [visitNew, recommendedKeys]);
  // Only what is on screen counts as shown: the New block, and the New tags on the clean-up cards. A clean-up job hides both.
  // A job the service reports is on its way to the screen even before its first read lands, so it counts as hiding them.
  const jobHides = jobShown || !!findings?.activeCleanupJobId;
  const newBlockShown = !jobHides && source === 'ready' && newOnly.length > 0;
  const cardsShown = !jobHides && recommended.length > 0;
  const shownKeys = useMemo(() => {
    if (!findings || !seenTracked(findings)) return [];
    const unseen = new Set(unseenFlaggedItems(findings).map(i => i.key));
    const onScreen = [...(newBlockShown ? newOnly : []), ...(cardsShown ? recommended.filter(i => visitNewKeys.has(i.key)) : [])];
    return onScreen.map(i => i.key).filter(k => unseen.has(k));
  }, [findings, newBlockShown, newOnly, cardsShown, recommended, visitNewKeys]);
  useMarkFindingsSeen({ keys: shownKeys, loadedHidden, refresh: refreshQuiet });
  const names = useMemo(() => titleMap(findings?.items ?? [], t), [findings, t]);

  // No navigation host (the kiosk) leaves a row informational rather than a dead button.
  const open = (target: HomeTarget) => {
    if (!host) return undefined;
    const { id, params } = homeOpenArgs(target);
    return () => { openDestination(host, id, params); };
  };
  // A page whose service went away keeps its last readings but opens nothing.
  const openRow = (row: CheckupRow) => (source === 'offline' ? undefined : row.target === 'scan' ? onOpenScan : row.target ? open(row.target) : undefined);

  const keep = (item: ScanItem) => {
    if (keeping.has(item.key)) return;
    setKeeping(prev => new Set(prev).add(item.key));
    void putScanMark(item.key, 'known')
      .then(ok => { if (!ok) { push({ title: t('wingman.scan.actionFailed') }); return refreshQuiet(); } return refresh(); })
      .finally(() => setKeeping(prev => { const next = new Set(prev); next.delete(item.key); return next; }));
  };
  const closeJob = () => {
    cleanup.clear();
    void refresh();
  };

  return (
    <div className={styles.home}>
      <HomeCheckup
        rows={checkup}
        open={openRow}
        checked={checkedLine}
        action={checkAction}
        loading={source === 'loading' || (source === 'ready' && inputs.loaded !== true && checkup.length === 0)}
        status={status}
      />
      {hero?.kind === 'locked' && blocked && <div className={styles.gate}>{blocked}</div>}
      {newBlockShown && (
        <HomeNewFindings
          tracked={findings !== null && seenTracked(findings)}
          items={newOnly}
          limit={NEW_SHOWN}
          nowMs={openedMs}
          busyKeys={keeping}
          locked={cleanup.active || run.running || source !== 'ready'}
          onKeep={keep}
          onClean={(item, action) => cleanup.start([{ key: item.key, action }])}
          onSeeAll={onOpenScanNew}
        />
      )}
      <HomeRecommendations
        items={recommended}
        newKeys={visitNewKeys}
        run={cleanup}
        names={names}
        nowMs={openedMs}
        busyKeys={keeping}
        scanBusy={run.running}
        gives={introGives}
        givesLabel={introKind === 'attention' ? t('wingman.hero.gives.title') : t('wingman.hero.cleaned.gives')}
        undoText={introUndo === 'restore' ? t('wingman.undo.restore') : introUndo === 'startup' ? t('wingman.undo.startup') : null}
        readOnly={source !== 'ready'}
        onKeep={keep}
        onSeeAll={onOpenScan}
        onCloseJob={closeJob}
      />
      <HomeHandled
        feed={feed}
        total={handledTotal}
        reclaimed={reclaimed}
        nowMs={handledNow}
        fmt={fmt}
        open={item => (item.target === 'scan' ? onOpenScan : open(item.target))}
      />
      <HomeAsk blocked={hero?.kind === 'locked' ? undefined : blocked} disabled={disabled} suggestions={suggestions} examples={examples} onRun={onRun} />
      {cards.length > 0 && (
        <>
          <div>
            <Button size="sm" icon={cardsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />} aria-expanded={cardsOpen} onClick={() => setCardsOpen(o => !o)}>
              {t(cardsOpen ? 'wingman.home.summary.hide' : 'wingman.home.summary.title')}
            </Button>
          </div>
          {cardsOpen && (
            <SettingsSection title={t('wingman.home.summary.title')} ariaLabel={t('wingman.home.summary.title')}>
              <div className={styles.statsHost}>
                <div className={styles.stats}>
                  {cards.map(card => (
                    <StatTile
                      key={card.id}
                      clamp
                      className={styles.tile}
                      heading={t(`wingman.home.card.${card.id}.title`)}
                      value={card.value}
                      label={t(card.detailKey, shortenNameParams(card.detailParams))}
                      fullLabel={t(card.detailKey, card.detailParams)}
                      onClick={open(card.target)}
                      ariaLabel={open(card.target) ? `${t(`wingman.home.card.${card.id}.title`)}: ${card.value}. ${t(card.detailKey, card.detailParams)}` : undefined}
                    />
                  ))}
                </div>
              </div>
            </SettingsSection>
          )}
        </>
      )}
    </div>
  );
}
