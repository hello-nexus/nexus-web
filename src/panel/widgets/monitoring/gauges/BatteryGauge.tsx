import { GaugeValue } from './GaugeValue';
import type { GaugeProps } from './types';
import { gaugeGradientCss } from '../../../theme/gaugeGradient';
import styles from './BatteryGauge.module.scss';

/** `inline` lays the bar and the value out on one line, for list rows. */
export function BatteryGauge({ value, formatted, label, gradient, inline = false }: GaugeProps & { inline?: boolean }) {
  const fillPercent = Math.max(0, Math.min(100, value));
  const fillStyle = gradient
    ? { width: '100%', background: gaugeGradientCss(gradient.stops, 90), clipPath: `inset(0 ${(100 - fillPercent).toFixed(2)}% 0 0)` }
    : { width: `${fillPercent}%` };

  return (
    <div className={inline ? `${styles.battery} ${styles.inline}` : styles.battery}>
      <div className={styles.shellWrap}>
        <div className={styles.shell}>
          <div className={styles.fill} style={fillStyle} data-skin-part="bar-fill" />
        </div>
        <div className={styles.cap} />
      </div>
      <div className={styles.info}>
        <GaugeValue formatted={formatted} className={styles.value} />
        {label && <span className={styles.label}>{label}</span>}
      </div>
    </div>
  );
}

export default BatteryGauge;
