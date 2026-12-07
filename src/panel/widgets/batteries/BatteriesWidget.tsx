import { useMemo } from 'react';
import { BatteryMedium } from 'lucide-react';
import { useSensorExtras } from '../../../hooks/useSensorExtras';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { localizeNumbers } from '../../../lib/units';
import { BatteryGauge } from '../monitoring/gauges/BatteryGauge';
import { usePanelPreview } from '../common/PanelPreviewContext';
import { BATTERIES_PREVIEW } from './batteriesPreviewData';
import { batteryRows, CHARGING_LABEL_KEY, stateLabelKey } from './batteriesData';
import styles from './BatteriesWidget.module.scss';

const GAUGE_DOMAIN: [number, number] = [0, 100];

/** One row of BatteryGauge per battery device in the extras topic; a sleeping or unreachable device keeps its last level, dimmed, with its state. */
export function BatteriesWidget() {
  const { t } = useTranslation();
  const { numberFormat } = useUnitPrefs();
  const preview = usePanelPreview();
  const extras = useSensorExtras(!preview);
  const rows = useMemo(() => batteryRows(preview ? BATTERIES_PREVIEW : extras.batteries), [preview, extras.batteries]);

  if (rows.length === 0) {
    return (
      <div className={`${styles.batteries} ${styles.isEmpty}`}>
        <div className={styles.empty}>
          <BatteryMedium className={styles.emptyIcon} aria-hidden />
          <span>{t('panel.batteries.empty')}</span>
        </div>
      </div>
    );
  }

  return (
    <ul className={styles.batteries} aria-label={t('panel.widget.batteries')}>
      {rows.map(row => {
        const label = row.state !== 'connected' ? t(stateLabelKey(row.state)) : row.charging ? t(CHARGING_LABEL_KEY) : '';
        return (
          <li key={row.id} className={styles.row} data-state={row.state}>
            <span className={styles.name}>{row.name}</span>
            <div className={styles.gauge}>
              {row.percent === null ? (
                <span className={styles.status}>{label}</span>
              ) : (
                <BatteryGauge
                  value={row.percent}
                  rawValue={row.percent}
                  formatted={localizeNumbers(`${row.percent}%`, numberFormat)}
                  label={label}
                  history={[]}
                  maxValue={100}
                  historyDomain={GAUGE_DOMAIN}
                />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
