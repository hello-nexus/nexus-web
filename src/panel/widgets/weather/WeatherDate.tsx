import { useTranslation } from '../../../lib/i18n';
import { formatDate } from '../../../lib/units';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useWallClock } from './useWallClock';

export interface WeatherDateProps {
  /** The location's UTC offset; the PC's own date shows without one. */
  utcOffsetSeconds: number | null | undefined;
  className: string;
}

// Owns the clock so a tile without the date does not re-render on its tick.
export function WeatherDate({ utcOffsetSeconds, className }: WeatherDateProps) {
  const { language } = useTranslation();
  const { dateFormat } = useUnitPrefs();
  const now = useWallClock();
  const text = utcOffsetSeconds === null || utcOffsetSeconds === undefined
    ? formatDate(new Date(now), dateFormat, { locale: language })
    : formatDate(new Date(now + utcOffsetSeconds * 1000), dateFormat, { locale: language, tz: 'UTC' });
  return <span className={className}>{text}</span>;
}
