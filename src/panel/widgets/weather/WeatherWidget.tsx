import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';
import { widgetLayoutSize } from '../../types';
import { Droplet, Wind } from 'lucide-react';
import { type WeatherLocation } from '../../../api/weather';
import { useTranslation } from '../../../lib/i18n';
import { resolveHour12 } from '../../../lib/units';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { Spinner } from '../../../components/common/Spinner/Spinner';
import { WidgetOfflineState } from '../common/WidgetOfflineState';
import { widgetSpinnerSize } from '../common/widgetSpinnerSize';
import { StableDigits } from '../common/StableDigits';
import type { WidgetProps } from '../types';
import { formatWeatherHour, weatherConditionKey } from './weatherConditions';
import { WeatherDate } from './WeatherDate';
import { WeatherIcon } from './WeatherIcon';
import { DAY_LABEL_KEYS, dailyMax, dailyMin, formatTemp, hourlyTemp, resolveUnit, upcomingHours } from './weatherFormat';
import { useWeatherSnapshot } from './useWeatherSnapshot';
import { WeatherSky } from './sky/WeatherSky';
import { barGradient, fahrenheitToCelsius } from './weatherTempColors';
import styles from './WeatherWidget.module.scss';

// Deck cells import the tile's glyph + formatting through here.
export { WeatherIcon, formatTemp, resolveUnit };

export function WeatherWidget({ widget, surface }: WidgetProps) {
  const { t } = useTranslation();
  const { timeFormat } = useUnitPrefs();
  const location = (widget.config?.location as WeatherLocation | null | undefined) ?? null;
  const { snap, loaded, fetchedAt: referenceNow } = useWeatherSnapshot(location);
  // Last drawable reading: the sky stays up and eases across while a newly
  // picked location loads, instead of dropping out behind the spinner.
  const [skySnap, setSkySnap] = useState(snap?.asOf ? snap : null);
  if (snap?.asOf && snap !== skySnap) setSkySnap(snap);

  const accentBars = widget.config?.accentBars === true;
  const hour12 = resolveHour12(timeFormat);
  function hourLabel(time: string) {
    return formatWeatherHour(
      time, hour12, t('panel.widget.weather.am'), t('panel.widget.weather.pm'));
  }

  function dayLabel(date: string, index: number) {
    if (index === 0) return t('datepicker.today');
    const parsed = new Date(`${date}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return date.slice(5);
    return t(DAY_LABEL_KEYS[parsed.getDay()]) || date.slice(5);
  }

  const unit = resolveUnit(widget.config?.unit as string | undefined, snap?.countryCode);
  const showCondition = (widget.config?.showCondition as boolean | undefined) ?? true;
  const showLocation = (widget.config?.showLocation as boolean | undefined) ?? true;
  const showDetails = (widget.config?.showDetails as boolean | undefined) ?? true;
  const showDate = widget.config?.showDate === true;
  const animatedSky = widget.config?.animatedSky === true;
  const tempValue = snap ? (unit === 'F' ? snap.temperatureF : snap.temperatureC) : null;
  const conditionKey = weatherConditionKey(snap?.weatherCode);
  const conditionText = conditionKey ? t(conditionKey) : (snap?.condition || '');
  const tempText = formatTemp(tempValue);

  const size = widgetLayoutSize(widget.size);
  const wide = size === '4x2';
  const large = size === '4x4';
  const compact = size === '2x2';
  const portrait = size === '2x4';

  const withSky = (content: ReactNode) => (animatedSky && skySnap
    ? <WeatherSky snap={skySnap} surface={surface} round={widget.size === '2x2round'}>{content}</WeatherSky>
    : content);

  if (!loaded) {
    return withSky(
      <div className={styles.loading}>
        <Spinner size={widgetSpinnerSize(size)} color="var(--panel-accent-glow)" />
      </div>,
    );
  }

  // An empty asOf is the service's "no data at all" marker (upstream
  // unreachable and no cached reading worth serving), so the tile says so
  // instead of drawing an unknown-condition glyph over placeholder readings.
  if (!snap || !snap.asOf) {
    return <WidgetOfflineState compact={size === '1x1'} />;
  }

  const now = referenceNow || 0;
  // With the provider's local reading time the strip starts at the
  // location's current hour; without it (older service) the rows are read as
  // browser-local and filtered against the fetch clock.
  const hourlyItems = (snap?.localTime ? upcomingHours(snap, 48) : (snap?.hourly ?? []))
    .filter((item) => hourlyTemp(item, unit) !== null && hourlyTemp(item, unit) !== undefined)
    .filter((item) => {
      if (snap?.localTime) return true;
      const t2 = new Date(item.time).getTime();
      return Number.isNaN(t2) || t2 >= now - 60 * 60 * 1000;
    })
    .slice(0, 6);
  const dailyItems = (snap?.daily ?? [])
    .filter((item) => dailyMin(item, unit) !== null && dailyMax(item, unit) !== null)
    .slice(0, 5);
  const todayMin = dailyItems[0] ? dailyMin(dailyItems[0], unit) : null;
  const todayMax = dailyItems[0] ? dailyMax(dailyItems[0], unit) : null;
  const hasHiLo = todayMax !== null && todayMax !== undefined && todayMin !== null && todayMin !== undefined;
  const lows = dailyItems.map((item) => dailyMin(item, unit)).filter((value): value is number => value !== null && value !== undefined);
  const highs = dailyItems.map((item) => dailyMax(item, unit)).filter((value): value is number => value !== null && value !== undefined);
  const weekMin = lows.length > 0 ? Math.min(...lows) : 0;
  const weekMax = highs.length > 0 ? Math.max(...highs) : 1;
  const weekRange = weekMax - weekMin || 1;

  const renderStats = (className: string) => {
    if (!showDetails || (snap?.humidityPct == null && snap?.windKph == null)) return null;
    return (
      <div className={className}>
        {snap?.humidityPct != null && (
          <span className={styles.stat}><Droplet strokeWidth={1.7} /> {Math.round(snap.humidityPct)}%</span>
        )}
        {snap?.windKph != null && (
          <span className={styles.stat}><Wind strokeWidth={1.7} /> {Math.round(snap.windKph)}</span>
        )}
      </div>
    );
  };

  const renderTop = () => (
    <div className={styles.largeTop}>
      <div className={styles.largeCurrent}>
        <div className={styles.largeTemp}><StableDigits text={tempText} /></div>
        {renderStats(styles.largeCurrentStats)}
      </div>
      <div className={styles.largeMeta}>
        <div className={styles.largeDescRow}>
          <WeatherIcon code={snap?.weatherCode} className={styles.largeIcon} strokeWidth={1.5} />
          {showCondition && <span className={styles.largeDescription}>{conditionText}</span>}
        </div>
        {(showDate || hasHiLo) && (
          <div className={styles.largeTodayRow}>
            <div className={styles.largeTodayWrap}>
              {showDate && <WeatherDate utcOffsetSeconds={snap.utcOffsetSeconds} className={styles.largeDate} />}
              {hasHiLo && (
                <span className={styles.largeHiLo}>
                  {t('panel.widget.weather.hiLo', { hi: Math.round(todayMax), lo: Math.round(todayMin) })}
                </span>
              )}
            </div>
          </div>
        )}
        {showLocation && <span className={styles.largeLocation}>{snap?.locationLabel || ''}</span>}
      </div>
    </div>
  );

  const renderHourly = () => {
    if (hourlyItems.length === 0) return null;
    return (
      <div className={styles.hourlyRow}>
        {hourlyItems.map((item, index) => {
          return (
            <div key={`${item.time}-${index}`} className={styles.hourlyItem}>
              <span className={styles.hourlyLabel}>{hourLabel(item.time)}</span>
              <WeatherIcon code={item.weatherCode} className={styles.hourlyIcon} strokeWidth={1.5} />
              <span className={styles.hourlyTemp}>{formatTemp(hourlyTemp(item, unit))}</span>
            </div>
          );
        })}
      </div>
    );
  };

  // 4x4 shows a per-day range bar; 2x4 drops the bar and leaves the column
  // empty so the low/high stay aligned to the same columns.
  const renderDailyList = (showBars: boolean) => (
    <div className={styles.dailyList}>
      {dailyItems.length > 0 ? dailyItems.map((item, index) => {
        const min = dailyMin(item, unit) ?? weekMin;
        const max = dailyMax(item, unit) ?? weekMax;
        const barLeft = Math.max(0, Math.min(100, ((min - weekMin) / weekRange) * 100));
        const barRight = Math.max(0, Math.min(100, ((weekMax - max) / weekRange) * 100));
        const barStyle = {
          '--weather-bar-left': `${barLeft}%`,
          '--weather-bar-right': `${barRight}%`,
        } as CSSProperties;
        if (!accentBars) {
          const toC = (v: number) => (unit === 'F' ? fahrenheitToCelsius(v) : v);
          barStyle.background = barGradient(toC(min), toC(max));
          barStyle.boxShadow = 'none';
        } else {
          barStyle.background = 'var(--accent-glow)';
        }
        const showDot = !accentBars && index === 0 && tempValue !== null && tempValue !== undefined;
        const dotLeft = Math.max(0, Math.min(100, (((tempValue ?? 0) - weekMin) / weekRange) * 100));
        return (
          <Fragment key={`${item.date}-${index}`}>
            <span className={styles.dailyDay}>{dayLabel(item.date, index)}</span>
            <div className={styles.dailyIcon}>
              <WeatherIcon code={item.weatherCode} className={styles.dailyIconSvg} strokeWidth={1.6} />
            </div>
            <span className={styles.dailyLo}>{formatTemp(min)}</span>
            {showBars ? (
              <div className={styles.dailyBarCell}>
                <div className={styles.dailyBarTrack}>
                  <div className={styles.dailyBarFill} style={barStyle} />
                </div>
                {showDot && <span className={styles.dailyBarDot} style={{ left: `${dotLeft}%` }} />}
              </div>
            ) : (
              <span className={styles.dailySpacer} />
            )}
            <span className={styles.dailyHi}>{formatTemp(max)}</span>
          </Fragment>
        );
      }) : (
        <div className={styles.forecastEmpty}>{t('panel.widget.weather.noForecast')}</div>
      )}
    </div>
  );

  // `full` is false on a 1x1, which has room for the glyph and temperature only.
  const renderCurrentBlock = (sizeClass: string, full: boolean) => (
    <div className={`${styles.compact} ${sizeClass}`}>
      <div className={styles.compactCurrent}>
        <div className={styles.compactIconWrap}>
          <WeatherIcon code={snap?.weatherCode} className={styles.compactIcon} strokeWidth={1.4} />
        </div>
        <div className={styles.compactReadout}>
          <div className={styles.compactTemp}><StableDigits text={tempText} /></div>
        </div>
      </div>
      {full && renderStats(styles.compactStats)}
      {full && showCondition && <div className={styles.compactCondition}>{conditionText}</div>}
      {full && showLocation && <div className={styles.compactLocation}>{snap?.locationLabel || ''}</div>}
      {full && showDate && <WeatherDate utcOffsetSeconds={snap.utcOffsetSeconds} className={styles.compactDate} />}
    </div>
  );

  if (large) {
    return withSky(
      <div className={`${styles.large} ${styles.largeTall}`}>
        <div className={styles.topSection}>
          {renderTop()}
          {renderHourly()}
        </div>

        <div className={styles.divider} />
        {renderDailyList(true)}
      </div>
    );
  }

  if (wide) {
    return withSky(
      <div className={`${styles.large} ${styles.largeWide}`}>
        <div className={styles.topSection}>
          {renderTop()}
          {renderHourly()}
        </div>
      </div>
    );
  }

  if (portrait) {
    return withSky(
      <div className={styles.portrait}>
        {renderCurrentBlock(`${styles.compact2x2} ${styles.portraitCurrent}`, true)}
        <div className={styles.divider} />
        {renderDailyList(false)}
      </div>
    );
  }

  return withSky(renderCurrentBlock(compact ? styles.compact2x2 : styles.compact1x1, compact));
}

export default WeatherWidget;
