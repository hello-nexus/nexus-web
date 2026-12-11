import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '../../common/Button/Button';
import { Card } from '../../common/Card/Card';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { StatTile } from '../../common/StatTile/StatTile';
import { useTranslation } from '../../../lib/i18n';
import { convertTemperature, tempUnitSymbol } from '../../../lib/units';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useMetricHistoryApps } from '../../../hooks/useMetricHistoryApps';
import { useDiagnosticsTemperatures } from '../../../hooks/useDiagnosticsTemperatures';
import { fetchFpsSessionsInRange, type FpsRangeSession } from '../../../api/fps';
import { formatDuration } from '../../../lib/formatDuration';
import { fetchGuard, type GuardResponse } from '../../../api/cooling';
import { formatBillingDate } from '../SettingsView/Account/billingUtils';
import { gamingWeek, guardCatch, homeExamples, hottestMoment, topApps, HOME_TEMPERATURE_HOURS, HOME_WINDOW_DAYS, type HomeExampleGroup } from './homeSummary';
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

/** The last 7 days, read when the tab opens and again whenever the page becomes visible. */
function useWeekRange() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') setNow(Date.now()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  return useMemo(() => ({ from: now - HOME_WINDOW_DAYS * DAY_MS, to: now }), [now]);
}

const SESSION_LIMIT = 5000;

/** The week's play sessions, fetched once per range (mount, or the page becoming visible), never polled. */
function useWeekSessions(enabled: boolean, range: { from: number; to: number }): FpsRangeSession[] {
  const [sessions, setSessions] = useState<FpsRangeSession[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetchFpsSessionsInRange(range.from, range.to, SESSION_LIMIT)
      .then(r => { if (live) setSessions(r?.sessions ?? []); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [enabled, range]);
  return sessions;
}

/** The thermal guard once, on mount: the summary only needs the last trip, not a live poll. */
function useGuardOnce(enabled: boolean): GuardResponse | null {
  const [guard, setGuard] = useState<GuardResponse | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetchGuard().then(g => { if (live) setGuard(g); }).catch(() => undefined);
    return () => { live = false; };
  }, [enabled]);
  return guard;
}

/** Wingman Pro landing tab: facts read from this PC with no AI call, then one-click prompts. */
export function WingmanHome({ serviceOnline, blocked, disabled, onRun }: WingmanHomeProps) {
  const { t, language } = useTranslation();
  const { monitoringTempUnit, dateFormat } = useUnitPrefs();
  const range = useWeekRange();
  const apps = useMetricHistoryApps(serviceOnline, 'cpu', range.from, range.to, false);
  const temps = useDiagnosticsTemperatures(serviceOnline, TEMPERATURE_QUERY);
  const guard = useGuardOnce(serviceOnline);
  const sessions = useWeekSessions(serviceOnline, range);

  const decimal = useMemo(() => new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), [language]);
  const whole = useMemo(() => new Intl.NumberFormat(language, { maximumFractionDigits: 0 }), [language]);
  // Sample data from a build without the service must never read as this PC's facts.
  const busiest = apps.supported && !apps.mocked ? topApps(apps.apps) : [];
  const hottest = temps.mocked ? null : hottestMoment(temps.data);
  const caught = guardCatch(guard, range.to);
  const gaming = gamingWeek(sessions, range.from, range.to);
  const temperature = (c: number) => `${whole.format(convertTemperature(c, monitoringTempUnit))}${tempUnitSymbol(monitoringTempUnit)}`;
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
                    <li key={app.name}><span className={styles.appName}>{app.name}</span><span>{t('wingman.home.apps.value', { percent: decimal.format(app.percent) })}</span></li>
                  ))}
                </ul>
              </Card>
            )}
            {hottest && (
              <StatTile
                value={temperature(hottest.peakC)}
                label={hottest.episodes !== null && hottest.episodes > 0
                  ? t('wingman.home.hottest.withEpisodes', { part: hottest.kind.toUpperCase(), count: whole.format(hottest.episodes) })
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
                value={formatDuration(gaming.ms)}
                label={gaming.topAvgFps !== null
                  ? t('wingman.home.gaming.label', { game: gaming.topGame, fps: whole.format(gaming.topAvgFps) })
                  : t('wingman.home.gaming.labelNoFps', { game: gaming.topGame })}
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
