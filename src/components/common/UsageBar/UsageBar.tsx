import styles from './UsageBar.module.scss';

interface UsageBarProps {
  /** Fraction in [0, 1]. Clamped - never exceeds the track. */
  value: number;
  /** Override the fill color. Defaults to var(--accent). */
  color?: string;
  /** Fraction in [0, 1] drawn inside the fill as a stronger segment, for a part of the filled share. */
  partValue?: number;
  /** Eases the fill to a new value (default). Pass false for an immediate jump. */
  smooth?: boolean;
}

export function UsageBar({ value, color, partValue, smooth = true }: UsageBarProps) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className={styles.track}>
      {pct > 0 && (
        <div
          className={styles.fill}
          style={{ width: `${pct}%`, ...(color ? { background: color } : {}), ...(smooth ? {} : { transition: 'none' }) }}
        />
      )}
      {partValue !== undefined && partValue > 0 && (
        <div className={styles.part} style={{ width: `${Math.min(Math.max(0, value), Math.min(1, partValue)) * 100}%`, ...(smooth ? {} : { transition: 'none' }) }} />
      )}
    </div>
  );
}
