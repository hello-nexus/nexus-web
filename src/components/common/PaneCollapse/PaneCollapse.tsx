import { useCallback, useRef, type MouseEvent, type ReactNode, type Ref } from 'react';
import { Badge } from '../Badge/Badge';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';
import styles from './PaneCollapse.module.scss';

/*
 * Column collapse by its title. The expanded title is a button; collapsing
 * leaves a slim strip, and the pane icon button in the title row expands it
 * again; the title is its accessible name and tooltip.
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
    <button type="button" ref={buttonRef} data-assist-allow="true" className={`${styles.titleButton} ${className ?? ''}`} aria-expanded aria-controls={controls} onClick={e => { noteToggleSource(e); onCollapse(); }}>
      {title}
    </button>
  );
}

/** The collapsed column's expand control, kept in the pane-title row so it sits level with the other columns' titles. */
export function PaneExpandButton({ title, icon, label, onExpand, buttonRef, controls, side = 'right' }: {
  title: string;
  icon: ReactNode;
  /** Accessible name; defaults to the title. */
  label?: string;
  onExpand: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  /** Id of the region this expands. */
  controls?: string;
  /** Tooltip side: away from the window edge the column hugs. */
  side?: 'right' | 'left';
}) {
  return (
    <HoverTooltip body={title} side={side}>
      <button type="button" ref={buttonRef} data-assist-allow="true" className={styles.expandButton} aria-expanded={false} aria-controls={controls}
        aria-label={label ?? title} onClick={e => { noteToggleSource(e); onExpand(); }}>
        {icon}
      </button>
    </HoverTooltip>
  );
}

/** The slim column left behind: an optional count over the strip's children. */
export function PaneStrip({ count, className, children }: {
  /** Item count of the column, drawn as the expanded title's count badge so both read the same. */
  count?: number;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`${styles.strip} ${className ?? ''}`}>
      {count != null && <span aria-hidden><Badge label={String(count)} compact color="var(--text-dim)" /></span>}
      {children}
    </div>
  );
}

/** Per-item squares stacked in a strip; scrolls inside the strip when long. */
export function PaneStripList({ label, children }: { label: string; children: ReactNode }) {
  return <ul className={styles.indicatorList} aria-label={label}>{children}</ul>;
}

/** One square: a button that picks its item; a keyboard press lets the page's `usePaneToggleFocus.request()` carry focus on. */
export function PaneStripItem({ label, tooltip, selected, onSelect, children }: {
  /** Accessible name, e.g. the item's name and value. */
  label: string;
  tooltip: ReactNode;
  selected?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <li className={styles.indicatorCell}>
      <HoverTooltip body={tooltip} side="right">
        <button type="button" data-assist-allow="true" className={`${styles.indicator} ${selected ? styles.indicatorSelected : ''}`} aria-label={label} aria-pressed={selected ?? false} onClick={e => { noteToggleSource(e); onSelect(); }}>
          <span className={styles.indicatorTrack} aria-hidden>{children}</span>
        </button>
      </HoverTooltip>
    </li>
  );
}

/** Bottom-to-top fill of an indicator; null (no reading) leaves the track empty. */
export function PaneStripLevel({ percent }: { percent: number | null }) {
  const fraction = percent === null ? 0 : Math.max(0, Math.min(100, percent)) / 100;
  return <span className={styles.indicatorLevel} data-level={fraction} style={{ transform: `scaleY(${fraction})` }} />;
}
