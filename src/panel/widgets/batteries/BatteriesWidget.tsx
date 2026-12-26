import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { WidgetProps } from '../types';
import { widgetLayoutSize } from '../../types';
import { BatteryMedium } from 'lucide-react';
import { EMPTY_SENSOR_EXTRAS, useSensorExtras } from '../../../hooks/useSensorExtras';
import { useFeatureFlags, useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { localizeNumbers } from '../../../lib/units';
import { BatteryGauge } from '../monitoring/gauges/BatteryGauge';
import { usePanelPreview } from '../common/PanelPreviewContext';
import { BATTERIES_PREVIEW } from './batteriesPreviewData';
import { useSensorAlerts } from '../../../hooks/useSensorAlerts';
import { batteryRows, isLowBattery, rowLabelKey } from './batteriesData';
import styles from './BatteriesWidget.module.scss';

const GAUGE_DOMAIN: [number, number] = [0, 100];
// Row heights, handed to the stylesheet as --battery-row so the fit count and the grid agree. 4x2 uses one-line compact rows.
const ROW_PX = 60;
const COMPACT_ROW_PX = 30;
const rowStyle = (px: number) => ({ '--battery-row': `${px}px` }) as CSSProperties;

/** Rows to draw and how many devices the "+N more" line stands for, given how many rows fit. */
export function visibleRows<T>(rows: readonly T[], fit: number): { shown: readonly T[]; more: number } {
  if (rows.length <= fit) return { shown: rows, more: 0 };
  const shown = rows.slice(0, Math.max(0, fit - 1));
  return { shown, more: rows.length - shown.length };
}

/** Whole rows that fit in the list's content box; every row while it has not been measured. A callback ref, since the list mounts after the first extras frame. */
function useRowsThatFit(rowPx: number): [(el: HTMLUListElement | null) => void, number] {
  const [el, setEl] = useState<HTMLUListElement | null>(null);
  const [fit, setFit] = useState(Number.POSITIVE_INFINITY);
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      const height = entries[entries.length - 1]?.contentRect.height ?? 0;
      if (height > 0) setFit(Math.max(1, Math.floor(height / rowPx)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, rowPx]);
  return [setEl, fit];
}

// A trailing number the service adds to tell same-named devices apart ("Xbox Wireless Controller 2").
const NUMBERED = /^(.*\S)\s+(\d+)$/;

/** The device name; in compact rows a trailing number stays visible when the rest is cut off. */
function DeviceName({ name, compact }: { name: string; compact: boolean }) {
  const numbered = compact ? NUMBERED.exec(name) : null;
  if (!numbered) return <span className={styles.name}>{name}</span>;
  return (
    <span className={styles.numberedName}>
      <span className={styles.name}>{numbered[1]}</span>
      <span className={styles.number}>{numbered[2]}</span>
    </span>
  );
}

/** One row of BatteryGauge per battery device in the extras topic; a sleeping or unreachable device keeps its last level, dimmed, with its state. */
export function BatteriesWidget({ widget }: Partial<WidgetProps>) {
  const { t } = useTranslation();
  const { numberFormat } = useUnitPrefs();
  const preview = usePanelPreview();
  const extras = useSensorExtras(!preview);
  const rows = useMemo(() => batteryRows(preview ? BATTERIES_PREVIEW : extras.batteries), [preview, extras.batteries]);
  const flags = useFeatureFlags();
  const alerts = useSensorAlerts(!preview && flags.diagnostics);
  const compact = rows.length > 1 && widget ? widgetLayoutSize(widget.size) === '4x2' : false;
  const rowPx = compact ? COMPACT_ROW_PX : ROW_PX;
  const [listRef, fit] = useRowsThatFit(rowPx);
  const { shown, more } = visibleRows(rows, fit);

  // The shared empty placeholder stands in until the first extras frame lands.
  if (!preview && extras === EMPTY_SENSOR_EXTRAS) return <div className={styles.batteries} />;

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
    <ul ref={listRef} className={styles.batteries} data-compact={compact ? 'true' : 'false'} style={rowStyle(rowPx)} aria-label={t('panel.widget.batteries')}>
      {shown.map(row => {
        const labelKey = rowLabelKey(row);
        const label = labelKey ? t(labelKey) : '';
        return (
          <li key={row.id} className={styles.row} data-state={row.state} data-low={isLowBattery(row, alerts.rules) ? 'true' : undefined}>
            <div className={styles.who}>
              <DeviceName name={row.name} compact={compact} />
              {row.percent !== null && label && <span className={styles.sub}>{label}</span>}
            </div>
            <div className={styles.gauge}>
              {row.percent === null ? (
                <span className={styles.status}>{label}</span>
              ) : (
                <BatteryGauge
                  inline={compact}
                  value={row.percent}
                  rawValue={row.percent}
                  formatted={row.levelText ?? (row.levelKey ? t(row.levelKey) : localizeNumbers(`${row.percent}%`, numberFormat))}
                  label=""
                  history={[]}
                  maxValue={100}
                  historyDomain={GAUGE_DOMAIN}
                />
              )}
            </div>
          </li>
        );
      })}
      {more > 0 && <li className={styles.more}>{t('panel.batteries.more', { count: more })}</li>}
    </ul>
  );
}
