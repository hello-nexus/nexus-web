import { useCallback, useRef, type MouseEvent, type ReactNode, type Ref } from 'react';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';
import styles from './PaneCollapse.module.scss';

/*
 * Column collapse by its title. The expanded title is a button; collapsing
 * leaves a slim strip whose icon is the button that expands it again; the
 * title is its accessible name and tooltip.
 */

// Set by the toggle buttons right before their handler calls `request()`; detail 0 = keyboard.
let keyboardToggle = false;
const noteToggleSource = (e: MouseEvent) => { keyboardToggle = e.detail === 0; };

/**
 * Focus follows a keyboard toggle to the counterpart button (`claim`) when it mounts.
 * Pointer toggles skip it: the strip's focus-opened tooltip would latch open with no hover to close it.
 */
export function usePaneToggleFocus() {
  const pending = useRef(false);
  const request = useCallback(() => { pending.current = keyboardToggle; keyboardToggle = false; }, []);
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
    <button type="button" ref={buttonRef} className={`${styles.titleButton} ${className ?? ''}`} aria-expanded aria-controls={controls} onClick={e => { noteToggleSource(e); onCollapse(); }}>
      {title}
    </button>
  );
}

export function PaneStrip({ title, icon, count, label, onExpand, buttonRef, controls, className, children }: {
  title: string;
  /** Icon at the top of the strip; the title is its accessible name and tooltip. */
  icon: ReactNode;
  /** Shown under the icon, e.g. the number of devices in the column. */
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
      <HoverTooltip body={title} side="right">
        <button type="button" ref={buttonRef} className={styles.stripButton} aria-expanded={false} aria-controls={controls}
          aria-label={label ?? (count != null ? `${title}, ${count}` : title)} onClick={e => { noteToggleSource(e); onExpand(); }}>
          <span className={styles.stripIcon} aria-hidden>{icon}</span>
          {count != null && <span className={styles.stripCount}>{count}</span>}
        </button>
      </HoverTooltip>
      {children}
    </div>
  );
}

/** Quiet per-item indicators stacked under a strip's icon; scrolls inside the strip when long. */
export function PaneStripList({ label, children }: { label: string; children: ReactNode }) {
  return <ul className={styles.indicatorList} aria-label={label}>{children}</ul>;
}

/** One indicator rect. Not interactive; the strip's icon stays the only control. */
export function PaneStripItem({ label, tooltip, selected, children }: {
  /** Accessible name, e.g. the item's name and value. */
  label: string;
  tooltip: ReactNode;
  selected?: boolean;
  children: ReactNode;
}) {
  return (
    <HoverTooltip body={tooltip} side="right">
      <li className={`${styles.indicator} ${selected ? styles.indicatorSelected : ''}`} aria-label={label}>
        <span className={styles.indicatorTrack} aria-hidden>{children}</span>
      </li>
    </HoverTooltip>
  );
}

/** Bottom-to-top fill of an indicator; null (no reading) leaves the track empty. */
export function PaneStripLevel({ percent }: { percent: number | null }) {
  const fraction = percent === null ? 0 : Math.max(0, Math.min(100, percent)) / 100;
  return <span className={styles.indicatorLevel} data-level={fraction} style={{ transform: `scaleY(${fraction})` }} />;
}
