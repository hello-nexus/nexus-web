import { useState, type ReactNode } from 'react';
import { Button } from '../../common/Button/Button';
import { Card } from '../../common/Card/Card';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { StatTile } from '../../common/StatTile/StatTile';
import { useTranslation } from '../../../lib/i18n';
import { convertTemperature, tempUnitSymbol } from '../../../lib/units';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useMetricHistoryApps } from '../../../hooks/useMetricHistoryApps';
import { useDiagnosticsTemperatures } from '../../../hooks/useDiagnosticsTemperatures';
import { useThermalGuard } from '../../../hooks/useThermalGuard';
import { useFpsGames } from '../../../hooks/useFpsGames';
import { formatBillingDate } from '../SettingsView/Account/billingUtils';
import { gamingTotals, guardCatch, homeExamples, hottestMoment, topApps, HOME_TEMPERATURE_HOURS, HOME_WINDOW_DAYS, type HomeExampleGroup } from './homeSummary';
import styles from './WingmanHome.module.scss';

const DAY_MS = 86_400_000;
const TEMPERATURE_QUERY = { hours: HOME_TEMPERATURE_HOURS };
const GROUPS: HomeExampleGroup[] = ['analyze', 'report', 'build'];

interface WingmanHomeProps {
  serviceOnline: boolean;
  /** The Wingman Pro blocked state, shown above the examples; the summary needs no Wingman Pro and stays. */
  blocked?: ReactNode;
  /** Examples cannot run now (Wingman Pro blocked, or an ask is running). */
  disabled: boolean;
  onRun: (prompt: string, group: HomeExampleGroup) => void;
}

/** Wingman Pro landing tab: facts read from this PC with no AI call, then one-click prompts. */
export function WingmanHome({ serviceOnline, blocked, disabled, onRun }: WingmanHomeProps) {
  const { t, language } = useTranslation();
  const { monitoringTempUnit, dateFormat } = useUnitPrefs();
  const [range] = useState(() => { const to = Date.now(); return { from: to - HOME_WINDOW_DAYS * DAY_MS, to, now: to }; });
  const apps = useMetricHistoryApps(serviceOnline, 'cpu', range.from, range.to, false);
  const temps = useDiagnosticsTemperatures(serviceOnline, TEMPERATURE_QUERY);
  const { guard } = useThermalGuard(serviceOnline);
  const fps = useFpsGames();

  const busiest = apps.supported ? topApps(apps.apps) : [];
  const hottest = hottestMoment(temps.data);
  const caught = guardCatch(guard, range.now);
  const gaming = fps.supported ? gamingTotals(fps.gamesByKey.values()) : null;
  const temperature = (c: number) => `${Math.round(convertTemperature(c, monitoringTempUnit))}${tempUnitSymbol(monitoringTempUnit)}`;
  const hasSummary = busiest.length > 0 || hottest !== null || caught !== null || gaming !== null;
  const examples = homeExamples(busiest[0]?.name ?? null);

  return (
    <div className={styles.home}>
      {hasSummary && (
        <SettingsSection title={t('wingman.home.summary.title')} ariaLabel={t('wingman.home.summary.title')}>
          <div className={styles.stats}>
            {busiest.length > 0 && (
              <Card compact title={t('wingman.home.apps.title')} className={styles.appsCard}>
                <ul className={styles.apps}>
                  {busiest.map(app => (
                    <li key={app.name}><span className={styles.appName}>{app.name}</span><span>{t('wingman.home.apps.value', { percent: String(app.percent) })}</span></li>
                  ))}
                </ul>
              </Card>
            )}
            {hottest && (
              <StatTile
                value={temperature(hottest.peakC)}
                label={hottest.episodes > 0
                  ? t('wingman.home.hottest.withEpisodes', { part: hottest.kind.toUpperCase(), count: String(hottest.episodes) })
                  : t('wingman.home.hottest.label', { part: hottest.kind.toUpperCase() })}
              />
            )}
            {caught && (
              <StatTile
                value={temperature(caught.peakC)}
                label={t('wingman.home.guard.label', { date: formatBillingDate(new Date(caught.atUtcMs).toISOString(), dateFormat, language) })}
              />
            )}
            {gaming && (
              <StatTile
                value={t('wingman.home.gaming.value', { hours: String(gaming.hours) })}
                label={t('wingman.home.gaming.label', { game: gaming.topGame, fps: String(gaming.topAvgFps) })}
              />
            )}
          </div>
        </SettingsSection>
      )}
      <SettingsSection title={t('wingman.home.examples.title')} ariaLabel={t('wingman.home.examples.title')}>
        {blocked}
        {GROUPS.map(group => (
          <div key={group} className={styles.group} role="group" aria-label={t(`wingman.home.group.${group}`)}>
            <span className={styles.groupLabel}>{t(`wingman.home.group.${group}`)}</span>
            <div className={styles.examples}>
              {examples.filter(e => e.group === group).map(e => (
                <Button key={e.id} size="sm" tone="accent" disabled={disabled} onClick={() => onRun(t(e.key, e.params), group)}>
                  {t(e.key, e.params)}
                </Button>
              ))}
            </div>
          </div>
        ))}
      </SettingsSection>
    </div>
  );
}
