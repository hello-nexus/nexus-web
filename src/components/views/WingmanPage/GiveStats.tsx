import type { ReactNode } from 'react';
import styles from './StatusHero.module.scss';

export interface GiveItem { id: string; icon: ReactNode; value: string; label: string }

/** A short row of value and label pairs: what a clean-up gives back, or what it did. */
export function GiveStats({ items, ariaLabel }: { items: readonly GiveItem[]; ariaLabel: string }) {
  if (items.length === 0) return null;
  return (
    <ul className={styles.gives} aria-label={ariaLabel}>
      {items.map(item => (
        <li key={item.id} className={styles.give}>
          <span className={styles.giveIcon} aria-hidden>{item.icon}</span>
          <span className={styles.giveValue}>{item.value}</span>
          <span className={styles.giveLabel}>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
