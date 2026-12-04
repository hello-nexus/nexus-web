import type { ReactNode } from 'react';
import styles from './PaneCollapse.module.scss';

/*
 * Column collapse by its title. The expanded title is a button; collapsing
 * leaves a slim strip whose rotated title is the button that expands it again,
 * so the title and the strip are the only controls and no icon is involved.
 */

export function PaneTitleButton({ title, onCollapse, className }: { title: string; onCollapse: () => void; className?: string }) {
  return (
    <button type="button" className={`${styles.titleButton} ${className ?? ''}`} aria-expanded onClick={onCollapse}>
      {title}
    </button>
  );
}

export function PaneStrip({ title, count, onExpand, className, children }: {
  title: string;
  /** Shown under the rotated title, e.g. the number of devices in the column. */
  count?: ReactNode;
  onExpand: () => void;
  className?: string;
  /** Controls kept in the strip below the expand button. */
  children?: ReactNode;
}) {
  return (
    <div className={`${styles.strip} ${className ?? ''}`}>
      <button type="button" className={styles.stripButton} aria-expanded={false} onClick={onExpand}>
        <span className={styles.stripTitle}>{title}</span>
        {count != null && <span className={styles.stripCount}>{count}</span>}
      </button>
      {children}
    </div>
  );
}
