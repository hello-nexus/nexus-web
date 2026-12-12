import { useMemo, useState, type ReactNode } from 'react';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { pluralKey } from '../../../lib/pluralKey';
import type { Language } from '../../../lib/settings';
import { Bell, BellOff, ChevronRight, Download, Fan, FileText, Gamepad2, Lightbulb, Moon, Palette, PlugZap, RotateCcw, ShieldAlert, ShieldCheck, Sparkles, Thermometer, type LucideIcon } from 'lucide-react';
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
}

/** Wingman Pro landing tab: findings read from this PC with no AI call, then one-click prompts. */
export function WingmanHome({ serviceOnline, blocked, disabled, onRun }: WingmanHomeProps) {
  const { t, language } = useTranslation();
  const { monitoringTempUnit, dateFormat } = useUnitPrefs();
  const host = useCommandPaletteOptional()?.host ?? null;
  const inputs = useHomeInputs(serviceOnline);
  const handledInputs = useHandledEvents(serviceOnline);
  const [days, setDays] = useState<HandledRange>(7);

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

  // No navigation host (the kiosk) leaves a card informational rather than a dead button.
  const open = (target: HomeTarget) => {
    if (!host) return undefined;
    const { id, params } = homeOpenArgs(target);
    return () => { openDestination(host, id, params); };
  };

  return (
    <div className={styles.home}>
      <SettingsSection
        title={t('wingman.home.handled.title')}
        ariaLabel={t('wingman.home.handled.title')}
        action={(inRange.length > 0 || otherHasAny) ? (
          <ChipGroup
            ariaLabel={t('wingman.home.handled.range')}
            activeKey={String(days)}
            onChange={key => setDays(key === '30' ? 30 : 7)}
            options={HANDLED_RANGES.map(d => ({ key: String(d), label: t(`wingman.home.handled.range.${d}`) }))}
          />
        ) : undefined}
      >
        {total > 0 ? (
          <div className={styles.handled}>
            <div className={styles.heroRow}>
              <ShieldCheck className={styles.heroIcon} size={36} aria-hidden />
              <div className={styles.heroText}>
                <p className={styles.hero}>{t(pluralKey(`wingman.home.handled.hero.${rangeKey}`, language as Language, total), { count: fmt.whole(total) })}</p>
                {latest && (
                  <p className={styles.heroSub}>{t('wingman.home.handled.latest', { what: t(latest.key, latest.fullParams), when: fmt.ago(latest.t, handledNow) })}</p>
                )}
              </div>
            </div>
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
            <p className={styles.hero}>{t('wingman.home.handled.empty')}</p>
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
        )}
      </SettingsSection>
      {feed.length > 0 && (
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
            <div className={styles.examples}>
              {examples.filter(e => e.group === group).map(e => {
                const label = t(e.key, shortenNameParams(e.params));
                const full = t(e.key, e.params);
                const button = (
                  <Button key={e.id} size="md" block className={styles.example} disabled={disabled} onClick={() => onRun(full, group)}>
                    {label}
                  </Button>
                );
                return label === full ? button : <HoverTooltip key={e.id} body={full}>{button}</HoverTooltip>;
              })}
            </div>
          </div>
        ))}
      </SettingsSection>
    </div>
  );
}
