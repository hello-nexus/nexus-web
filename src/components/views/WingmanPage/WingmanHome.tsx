import { useMemo, type ReactNode } from 'react';
import { Button } from '../../common/Button/Button';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { StatTile } from '../../common/StatTile/StatTile';
import { useTranslation } from '../../../lib/i18n';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useCommandPaletteOptional } from '../../../search/CommandPaletteContext';
import { buildHomeCards, makeHomeFormat } from './homeInsights';
import { homeExamples, shortenNameParams, type HomeExampleGroup } from './homeSummary';
import { resolveHomeTarget, type HomeTarget } from './homeTargets';
import { useHomeInputs } from './useHomeInputs';
import styles from './WingmanHome.module.scss';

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

  const fmt = useMemo(() => makeHomeFormat(language, monitoringTempUnit, dateFormat), [language, monitoringTempUnit, dateFormat]);
  const cards = useMemo(() => buildHomeCards(inputs, fmt), [inputs, fmt]);
  const busiest = useMemo(() => {
    let top: { name: string; max: number } | null = null;
    for (const a of inputs.apps ?? []) if (top === null || a.avg > top.max) top = { name: a.name, max: a.avg };
    return top?.name ?? null;
  }, [inputs.apps]);
  const hottestPart = useMemo(() => {
    let best: { kind: string; c: number } | null = null;
    for (const s of inputs.temps?.supported ? inputs.temps.series : []) {
      if (s.kind !== 'cpu' && s.kind !== 'gpu') continue;
      for (const p of s.points) if (Number.isFinite(p.max) && (best === null || p.max > best.c)) best = { kind: s.kind, c: p.max };
    }
    return best ? best.kind.toUpperCase() : null;
  }, [inputs.temps]);
  const topGame = useMemo(() => {
    const ms = new Map<string, number>();
    for (const s of inputs.sessions) ms.set(s.name, (ms.get(s.name) ?? 0) + Math.max(0, s.endedUtcMs - s.startedUtcMs));
    let top: [string, number] | null = null;
    for (const e of ms) if (top === null || e[1] > top[1]) top = e;
    return top?.[0] ?? null;
  }, [inputs.sessions]);
  const examples = useMemo(() => homeExamples({ topApp: busiest, hottestPart, topGame }), [busiest, hottestPart, topGame]);

  // No navigation host (the kiosk) leaves a card informational rather than a dead button.
  const open = (target: HomeTarget) => {
    if (!host) return undefined;
    const route = resolveHomeTarget(target);
    return () => host.goView(route.view, route.subtab);
  };

  return (
    <div className={styles.home}>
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
                  <Button key={e.id} size="md" tone="accent" block disabled={disabled} onClick={() => onRun(full, group)}>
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
