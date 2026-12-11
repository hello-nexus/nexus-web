import { useMemo, type ReactNode } from 'react';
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
  const context = useMemo(() => exampleContext(inputs), [inputs]);
  const examples = useMemo(() => homeExamples(context), [context]);

  // No navigation host (the kiosk) leaves a card informational rather than a dead button.
  const open = (target: HomeTarget) => {
    if (!host) return undefined;
    const { id, params } = homeOpenArgs(target);
    return () => { openDestination(host, id, params); };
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
