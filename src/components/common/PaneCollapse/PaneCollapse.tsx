import { useCallback, useRef, type ReactNode, type Ref } from 'react';
import styles from './PaneCollapse.module.scss';

/*
 * Column collapse by its title. The expanded title is a button; collapsing
 * leaves a slim strip whose rotated title is the button that expands it again,
 * so the title and the strip are the only controls and no icon is involved.
 */

/**
 * Focus follows a toggle the user triggered: the button that unmounts takes
 * focus with it, so `request()` marks the toggle and `claim` (the counterpart
 * button's ref) takes focus when it mounts. A mount nobody requested never
 * steals focus.
 */
export function usePaneToggleFocus() {
  const pending = useRef(false);
  const request = useCallback(() => { pending.current = true; }, []);
  const claim = useCallback((el: HTMLButtonElement | null) => {
    if (el && pending.current) {
      pending.current = false;
      el.focus();
    }
  }, []);
  return { request, claim };
}

export function PaneTitleButton({ title, onCollapse, buttonRef, controls, className }: {
  title: string;
  onCollapse: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  /** Id of the region this title collapses. */
  controls?: string;
  className?: string;
}) {
  return (
    <button type="button" ref={buttonRef} className={`${styles.titleButton} ${className ?? ''}`} aria-expanded aria-controls={controls} onClick={onCollapse}>
      {title}
    </button>
  );
}

export function PaneStrip({ title, count, label, onExpand, buttonRef, controls, className, children }: {
  title: string;
  /** Shown under the rotated title, e.g. the number of devices in the column. */
  count?: ReactNode;
  /** Accessible name of the strip button; the title and count are separate spans. Defaults to "title, count". */
  label?: string;
  onExpand: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  /** Id of the region this strip expands. */
  controls?: string;
  className?: string;
  /** Controls kept in the strip below the expand button. */
  children?: ReactNode;
}) {
  return (
    <div className={`${styles.strip} ${className ?? ''}`}>
      {/* The title and count are separate spans, so name them apart explicitly. */}
      <button type="button" ref={buttonRef} className={styles.stripButton} aria-expanded={false} aria-controls={controls}
        aria-label={label ?? (count != null ? `${title}, ${count}` : undefined)} onClick={onExpand}>
        <span className={styles.stripTitle}>{title}</span>
        {count != null && <span className={styles.stripCount}>{count}</span>}
      </button>
      {children}
    </div>
  );
}
