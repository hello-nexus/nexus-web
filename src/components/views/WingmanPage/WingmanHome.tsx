import classNames from 'classnames';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { pluralKey } from '../../../lib/pluralKey';
import type { Language } from '../../../lib/settings';
import { Bell, BellOff, BrushCleaning, ChevronDown, ChevronRight, Download, Fan, FileText, Flag, Gamepad2, Lightbulb, Moon, Palette, PlugZap, RotateCcw, ScanSearch, ShieldAlert, ShieldCheck, Sparkles, Thermometer, type LucideIcon } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { StatTile } from '../../common/StatTile/StatTile';
import { useTranslation } from '../../../lib/i18n';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useCommandPaletteOptional } from '../../../search/CommandPaletteContext';
import { buildHomeCards, exampleContext, makeHomeFormat } from './homeInsights';
import { homeExamples, shortenNameParams, type HomeExampleGroup } from './homeSummary';
import { homeOpenArgs, type HomeTarget } from './homeTargets';
import { openDestination } from './wingmanDestinations';
import { useHomeInputs } from './useHomeInputs';
import { useHandledEvents } from './useHandledEvents';
import { buildHandledFeed, buildHandledTiles, handledInRange, handledTotal, HANDLED_RANGES, type HandledRange, type HandledTileId } from './handled';
import { useScanFindings } from './scan/useScanFindings';
import { formatDisk, formatMemory, scanHomeFacts } from './scan/scanUtils';
import styles from './WingmanHome.module.scss';

const DAY_MS = 86_400_000;

const TILE_ICONS: Record<HandledTileId, LucideIcon> = {
  lighting: Lightbulb, idleDim: Moon, conflicts: ShieldAlert, dynamicLighting: Sparkles, rgb: Palette, devices: PlugZap,
  fans: Fan, guard: Thermometer, focus: BellOff, setup: RotateCcw, updates: Download, alerts: Bell,
};

const GROUPS: HomeExampleGroup[] = ['analyze', 'report', 'build', 'tune'];

interface WingmanHomeProps {
  serviceOnline: boolean;
  /** The Wingman Pro blocked state, shown above the examples; the summary needs no Wingman Pro and stays. */
  blocked?: ReactNode;
  /** Examples cannot run now (Wingman Pro blocked, or an ask is running). */
  disabled: boolean;
  onRun: (prompt: string, group: HomeExampleGroup) => void;
  /** Opens the Scan tab; without it the scan section is informational. */
  onOpenScan?: () => void;
}

/** One example as a single-line row. The full sentence is on hover only when the row actually cuts it (or a long name was shortened). */
function ExampleRow({ label, full, disabled, onRun }: { label: string; full: string; disabled: boolean; onRun: () => void }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const measure = () => setCut(el.scrollWidth > el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [label]);
  return (
    <HoverTooltip body={cut || label !== full ? full : undefined}>
      <button type="button" className={styles.example} disabled={disabled} onClick={onRun}>
        <span ref={textRef} className={styles.exampleText}>{label}</span>
        <ChevronRight size={14} className={styles.exampleChevron} aria-hidden />
      </button>
    </HoverTooltip>
  );
}

/** Wingman Pro landing tab: findings read from this PC with no AI call, then one-click prompts. */
export function WingmanHome({ serviceOnline, blocked, disabled, onRun, onOpenScan }: WingmanHomeProps) {
  const { t, language } = useTranslation();
  const { monitoringTempUnit, dateFormat } = useUnitPrefs();
  const host = useCommandPaletteOptional()?.host ?? null;
  const inputs = useHomeInputs(serviceOnline);
  const handledInputs = useHandledEvents(serviceOnline);
  const [days, setDays] = useState<HandledRange>(7);
  const [handledOpen, setHandledOpen] = useState(false);
  const heroId = useId();
  const { load: scan } = useScanFindings(serviceOnline);

  const fmt = useMemo(() => makeHomeFormat(language, monitoringTempUnit, dateFormat), [language, monitoringTempUnit, dateFormat]);
  const cards = useMemo(() => buildHomeCards(inputs, fmt), [inputs, fmt]);
  const context = useMemo(() => exampleContext(inputs), [inputs]);
  const examples = useMemo(() => homeExamples(context), [context]);

  const handledNow = handledInputs.nowMs;
  const fromMs = handledNow - days * DAY_MS;
  const inRange = useMemo(() => handledInRange(handledInputs.events, handledNow, days), [handledInputs.events, handledNow, days]);
  const otherDays = HANDLED_RANGES.find(d => d !== days) ?? days;
  const otherHasAny = useMemo(() => handledInRange(handledInputs.events, handledNow, otherDays).length > 0, [handledInputs.events, handledNow, otherDays]);
  const tiles = useMemo(() => buildHandledTiles(inRange, fmt, fromMs), [inRange, fmt, fromMs]);
  const total = useMemo(() => handledTotal(tiles), [tiles]);
  const feed = useMemo(() => buildHandledFeed(inRange, fmt), [inRange, fmt]);
  const latest = feed[0] ?? null;
  const rangeKey = days === 7 ? 'week' : 'month';
  const guardWatching = inputs.guard !== null && inputs.guard.enabled !== false && (inputs.guard.state === 'normal' || inputs.guard.state === 'floor');

  // Only what the scan measured: nothing is shown for a scan that has not run, or on a system it does not support.
  const scanFacts = useMemo(
    () => (scan.kind === 'ok' && scan.data.supported && scan.data.lastScanUtcMs > 0 ? scanHomeFacts(scan.data) : null),
    [scan],
  );
  const scanFirstRun = scan.kind === 'ok' && scan.data.supported && scan.data.lastScanUtcMs === 0;

  const scannedLine = scanFacts ? t(pluralKey('wingman.home.scan.hero', language as Language, scanFacts.scanned), { count: fmt.whole(scanFacts.scanned) }) : '';
  // Debloat leads when the recommended items would give something back; counts of startup entries alone do not lead.
  const rc = scanFacts?.reclaimable ?? null;
  const reclaimLead = rc && (rc.memMb > 0 || rc.diskKnown)
    ? rc.diskKnown && rc.memMb > 0
      ? t('wingman.home.scan.reclaim.both', { mem: formatMemory(rc.memMb, language), disk: formatDisk(rc.diskMb, language) })
      : rc.diskKnown
        ? t('wingman.home.scan.reclaim.disk', { disk: formatDisk(rc.diskMb, language) })
        : t('wingman.home.scan.reclaim.mem', { mem: formatMemory(rc.memMb, language) })
    : null;

  const reclaimedLine = scanFacts
    ? scanFacts.reclaimedDiskMb !== null && scanFacts.reclaimedMemMb !== null
      ? t('wingman.home.scan.freedBoth', { disk: formatDisk(scanFacts.reclaimedDiskMb, language), mem: formatMemory(scanFacts.reclaimedMemMb, language) })
      : scanFacts.reclaimedDiskMb !== null
        ? t('wingman.home.scan.freedDisk', { disk: formatDisk(scanFacts.reclaimedDiskMb, language) })
        : t('wingman.home.scan.freedMem', { mem: formatMemory(scanFacts.reclaimedMemMb ?? 0, language) })
    : '';

  // No navigation host (the kiosk) leaves a card informational rather than a dead button.
  const open = (target: HomeTarget) => {
    if (!host) return undefined;
    const { id, params } = homeOpenArgs(target);
    return () => { openDestination(host, id, params); };
  };

  return (
    <div className={styles.home}>
      {scanFacts && (
        <SettingsSection
          title={t('wingman.home.scan.title')}
          ariaLabel={t('wingman.home.scan.title')}
          boxClassName={styles.scanBox}
        >
          {/* The whole block opens the Scan tab; the tiles inside are plain, so no control nests in another. */}
          <div
            className={classNames(styles.handled, styles.scanInner, onOpenScan && styles.scanLink)}
            role={onOpenScan ? 'button' : undefined}
            tabIndex={onOpenScan ? 0 : undefined}
            aria-label={onOpenScan ? t('wingman.home.scan.title') : undefined}
            aria-describedby={onOpenScan ? heroId : undefined}
            onClick={onOpenScan}
            onKeyDown={onOpenScan ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenScan(); } } : undefined}
          >
            <div className={styles.heroRow}>
              <ScanSearch className={styles.heroIcon} size={36} aria-hidden />
              <div className={styles.heroText}>
                <p id={heroId} className={styles.hero}>{reclaimLead ?? scannedLine}</p>
                {reclaimLead && <p className={styles.heroSub}>{scannedLine}</p>}
                {(scanFacts.reclaimedMemMb !== null || scanFacts.reclaimedDiskMb !== null) && (
                  <p className={styles.heroSub}>{reclaimedLine}</p>
                )}
                {scanFacts.firstScanPending && onOpenScan && (
                  <p className={styles.heroSub}>{t('wingman.home.scan.firstReady')}</p>
                )}
              </div>
            </div>
            <div className={styles.statsHost}>
              <div className={styles.stats}>
                <StatTile clamp className={styles.tile} icon={<Flag size={20} />} value={fmt.whole(scanFacts.flagged)} label={t('wingman.home.scan.tile.flagged')} />
                {scanFacts.cleaned > 0 && (
                  <StatTile clamp className={styles.tile} icon={<BrushCleaning size={20} />} value={fmt.whole(scanFacts.cleaned)} label={t('wingman.home.scan.tile.cleaned')} />
                )}
              </div>
            </div>
          </div>
        </SettingsSection>
      )}
      {scanFirstRun && (
        <SettingsSection title={t('wingman.home.scan.title')} ariaLabel={t('wingman.home.scan.title')}>
          <div className={styles.handled}>
            <p className={styles.heroSub}>{t('wingman.home.scan.none')}</p>
            {onOpenScan && <div><Button size="sm" tone="accent" icon={<ScanSearch size={14} />} onClick={onOpenScan}>{t('wingman.home.scan.run')}</Button></div>}
          </div>
        </SettingsSection>
      )}
      <SettingsSection
        title={t('wingman.home.handled.title')}
        ariaLabel={t('wingman.home.handled.title')}
        action={handledOpen && (inRange.length > 0 || otherHasAny) ? (
          <ChipGroup
            ariaLabel={t('wingman.home.handled.range')}
            activeKey={String(days)}
            onChange={key => setDays(key === '30' ? 30 : 7)}
            options={HANDLED_RANGES.map(d => ({ key: String(d), label: t(`wingman.home.handled.range.${d}`) }))}
          />
        ) : undefined}
      >
        <div className={styles.handledLine}>
          <ShieldCheck className={styles.lineIcon} size={20} aria-hidden />
          <span className={styles.lineText}>
            {total > 0 ? t(pluralKey(`wingman.home.handled.hero.${rangeKey}`, language as Language, total), { count: fmt.whole(total) }) : t('wingman.home.handled.empty')}
          </span>
          <Button size="sm" icon={handledOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />} aria-expanded={handledOpen} onClick={() => setHandledOpen(o => !o)}>
            {t(handledOpen ? 'wingman.home.handled.collapse' : 'wingman.home.handled.expand')}
          </Button>
        </div>
        {handledOpen && (total > 0 ? (
          <div className={styles.handled}>
            {latest && (
              <p className={styles.heroSub}>{t('wingman.home.handled.latest', { what: t(latest.key, latest.params), when: fmt.ago(latest.t, handledNow) })}</p>
            )}
            <div className={styles.statsHost}>
              <div className={styles.stats}>
                {tiles.map(tile => {
                  const go = open(tile.target);
                  const key = tile.plural ? pluralKey(tile.labelKey, language as Language, tile.count) : tile.labelKey;
                  const label = t(key, tile.labelParams);
                  const full = t(key, tile.fullParams);
                  const Icon = TILE_ICONS[tile.id];
                  return (
                    <StatTile
                      key={tile.id}
                      clamp
                      className={styles.tile}
                      icon={<Icon size={20} />}
                      value={tile.value}
                      label={label}
                      fullLabel={full}
                      onClick={go}
                      ariaLabel={go ? `${tile.value} ${full}` : undefined}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className={styles.handled}>
            <div className={styles.statsHost}>
              <div className={styles.stats}>
                {handledInputs.games > 0 && (
                  <StatTile clamp className={styles.tile} icon={<Gamepad2 size={20} />} value={fmt.whole(handledInputs.games)} label={t('wingman.home.handled.known.games')} onClick={open({ place: 'frames' })} />
                )}
                {handledInputs.reports > 0 && (
                  <StatTile clamp className={styles.tile} icon={<FileText size={20} />} value={fmt.whole(handledInputs.reports)} label={t('wingman.home.handled.known.reports')} onClick={open({ place: 'frames' })} />
                )}
                {guardWatching && (
                  <StatTile clamp className={styles.tile} icon={<Thermometer size={20} />} value={t('wingman.home.handled.known.guardValue')} label={t('wingman.home.handled.known.guard')} onClick={open({ place: 'cooling' })} />
                )}
              </div>
            </div>
          </div>
        ))}
      </SettingsSection>
      {handledOpen && feed.length > 0 && (
        <SettingsSection title={t('wingman.home.handled.feed.title')} ariaLabel={t('wingman.home.handled.feed.title')}>
          <ul className={styles.feed}>
            {feed.map(item => {
              const go = open(item.target);
              const text = t(item.key, item.params);
              const full = t(item.key, item.fullParams);
              const Icon = TILE_ICONS[item.category];
              const body = (
                <>
                  <Icon size={18} className={styles.feedIcon} aria-hidden />
                  <span className={styles.feedText}>{text}</span>
                  <span className={styles.feedTime}>{fmt.ago(item.t, handledNow)}</span>
                  {go && <ChevronRight size={16} className={styles.feedChevron} aria-hidden />}
                </>
              );
              const row = go
                ? <button type="button" className={styles.feedRow} aria-label={`${full}, ${fmt.ago(item.t, handledNow)}`} onClick={go}>{body}</button>
                : <div className={styles.feedRow}>{body}</div>;
              return (
                <li key={item.id} className={styles.feedItem}>
                  {text === full ? row : <HoverTooltip body={full}>{row}</HoverTooltip>}
                </li>
              );
            })}
          </ul>
        </SettingsSection>
      )}
      {cards.length > 0 && (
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
      <SettingsSection title={t('wingman.home.examples.title')} ariaLabel={t('wingman.home.examples.title')}>
        {blocked}
        {GROUPS.map(group => (
          <div key={group} className={styles.group} role="group" aria-label={t(`wingman.home.group.${group}`)}>
            <span className={styles.groupLabel}>{t(`wingman.home.group.${group}`)}</span>
            <ul className={styles.examples}>
              {examples.filter(e => e.group === group).map(e => (
                <li key={e.id}>
                  <ExampleRow label={t(e.key, shortenNameParams(e.params))} full={t(e.key, e.params)} disabled={disabled} onRun={() => onRun(t(e.key, e.params), group)} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </SettingsSection>
    </div>
  );
}
