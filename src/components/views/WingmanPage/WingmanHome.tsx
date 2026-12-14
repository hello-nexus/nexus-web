import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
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
import { buildCheckup, hasGoodSign, watchCount, type CheckupRow } from './homeCheckup';
import { buildHero, cleanupOutcome, type HeroSource } from './heroModel';
import { titleMap } from './scan/itemLabel';
import { StatusHero } from './StatusHero';
import { HomeCheckup } from './home/HomeCheckup';
import { HomeRecommendations } from './home/HomeRecommendations';
import { HomeHandled } from './home/HomeHandled';
import { HomeAsk } from './home/HomeAsk';
import { useScanFindings, useScanRun } from './scan/useScanFindings';
import { useCleanupRun } from './scan/useCleanupRun';
import { formatDisk, formatMemory, scanHomeFacts, topRecommended } from './scan/scanUtils';
import styles from './home/Home.module.scss';

const RECOMMENDED_SHOWN = 3;

interface WingmanHomeProps {
  serviceOnline: boolean;
  /** The Wingman Pro blocked state, shown above the question box; the checkup needs no Wingman Pro and stays. */
  blocked?: ReactNode;
  /** Examples cannot run now (Wingman Pro blocked, or an ask is running). */
  disabled: boolean;
  onRun: (prompt: string, group: HomeExampleGroup) => void;
  /** Opens the Scan tab on its clean-up view; without it the scan lines are informational. */
  onOpenScan?: () => void;
}

/** Wingman Pro landing tab: a verdict on this PC, what Wingman found and did, and a way to ask, all read from this PC with no AI call. */
export function WingmanHome({ serviceOnline, blocked, disabled, onRun, onOpenScan }: WingmanHomeProps) {
  const { t, language } = useTranslation();
  const { push } = useToastSafe();
  const { monitoringTempUnit, dateFormat } = useUnitPrefs();
  const host = useCommandPaletteOptional()?.host ?? null;
  const inputs = useHomeInputs(serviceOnline);
  const handledInputs = useHandledEvents(serviceOnline);
  const { load, refresh } = useScanFindings(serviceOnline);
  const findings = load.kind === 'ok' ? load.data : null;
  const run = useScanRun(serviceOnline && findings !== null && findings.supported, refresh);
  const cleanup = useCleanupRun(findings?.activeCleanupJobId);
  const [keeping, setKeeping] = useState<ReadonlySet<string>>(() => new Set());
  const [cardsOpen, setCardsOpen] = useState(false);
  const [openedMs] = useState(() => Date.now());

  const fmt = useMemo(() => makeHomeFormat(language, monitoringTempUnit, dateFormat), [language, monitoringTempUnit, dateFormat]);
  const cards = useMemo(() => buildHomeCards(inputs, fmt), [inputs, fmt]);
  const examples = useMemo(() => homeExamples(exampleContext(inputs)), [inputs]);
  const suggestions = useMemo(() => homeSuggestions(examples), [examples]);

  const checkup = useMemo(() => buildCheckup(findings, inputs), [findings, inputs]);
  const source: HeroSource = !serviceOnline ? 'offline'
    : load.kind === 'loading' ? 'loading'
      : load.kind === 'failed' ? 'failed'
        : load.kind === 'unavailable' || (findings !== null && !findings.supported) ? 'unsupported'
          : 'ready';
  const hero = useMemo(
    () => buildHero({
      source,
      findings,
      running: run.running,
      progress: run.progress,
      watchCount: watchCount(checkup),
      hasGood: hasGoodSign(checkup),
      inputsReady: inputs.loaded === true,
      scope: 'home',
      cleanup: cleanupOutcome(cleanup.job, cleanup.lost),
    }),
    [source, findings, run.running, run.progress, checkup, inputs.loaded, cleanup.job, cleanup.lost],
  );
  // The service says a clean-up is already running (started elsewhere): read the findings so this page adopts that job.
  useEffect(() => {
    if (cleanup.startCode === 'cleanup-running' || cleanup.startCode === 'already-queued') void refresh();
  }, [cleanup.startCode, refresh]);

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
  const names = useMemo(() => titleMap(findings?.items ?? [], t), [findings, t]);

  // No navigation host (the kiosk) leaves a row informational rather than a dead button.
  const open = (target: HomeTarget) => {
    if (!host) return undefined;
    const { id, params } = homeOpenArgs(target);
    return () => { openDestination(host, id, params); };
  };
  const openRow = (row: CheckupRow) => (row.target === 'scan' ? onOpenScan : row.target ? open(row.target) : undefined);
  const firstLook = checkup.find(r => r.state === 'warn' && r.id !== 'apps' && r.id !== 'startup');
  const onLook = firstLook ? openRow(firstLook) : undefined;

  const keep = (item: ScanItem) => {
    if (keeping.has(item.key)) return;
    setKeeping(prev => new Set(prev).add(item.key));
    void putScanMark(item.key, 'known')
      .then(ok => { if (!ok) push({ title: t('wingman.scan.actionFailed') }); })
      .then(() => refresh())
      .finally(() => setKeeping(prev => { const next = new Set(prev); next.delete(item.key); return next; }));
  };
  const closeJob = () => {
    cleanup.clear();
    void refresh();
  };

  return (
    <div className={styles.home}>
      <StatusHero
        model={hero}
        ago={ms => fmt.ago(ms, openedMs)}
        onCleanup={onOpenScan}
        onCheck={run.start}
        checking={run.running}
        onRetry={() => { void refresh(); }}
        onLook={onLook}
        onActivate={hero.kind === 'clear' && hero.checkedMs !== null ? onOpenScan : undefined}
      >
        {hero.kind === 'locked' ? blocked : null}
      </StatusHero>
      {run.startFailed && <p className={styles.startFailed} role="alert">{t('wingman.scan.startFailed')}</p>}
      <HomeCheckup rows={checkup} open={openRow} />
      <HomeRecommendations
        items={recommended}
        run={cleanup}
        names={names}
        nowMs={openedMs}
        busyKeys={keeping}
        scanBusy={run.running}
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
      <HomeAsk blocked={hero.kind === 'locked' ? undefined : blocked} disabled={disabled} suggestions={suggestions} examples={examples} onRun={onRun} />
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
