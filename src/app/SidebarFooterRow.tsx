import type { ReactNode } from 'react';
import classNames from 'classnames';
import { Spinner } from '../components/common/Spinner/Spinner';
import { HoverTooltip } from '../components/common/HoverTooltip/HoverTooltip';
import styles from './SidebarFooterRow.module.scss';

const BADGE_CAP = 99;

interface SidebarFooterRowProps {
  icon: ReactNode;
  label: string;
  /** Spoken name: the label plus whatever the right side and the badge say. Doubles as the compact tooltip. */
  ariaLabel: string;
  /** Muted text on the right; expanded sidebar only. */
  right?: ReactNode;
  /** Red count on the icon; hidden when 0. */
  badge?: number;
  /** A small spinner: on the right when expanded, on the icon when compact. */
  busy?: boolean;
  /** Green dot on the icon, for the compact rail where `right` is hidden. */
  dot?: boolean;
  active?: boolean;
  compact: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/** A quiet footer row styled like the nav rows; icon-only with a tooltip on the compact rail. */
export function SidebarFooterRow({ icon, label, ariaLabel, right, badge = 0, dot, busy, active, compact, disabled, onClick }: SidebarFooterRowProps) {
  const row = (
    <button
      type="button"
      className={classNames(styles.row, { [styles.active]: active, [styles.compact]: compact })}
      aria-label={ariaLabel}
      aria-current={active ? 'page' : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <span className={styles.icon} aria-hidden>
        {icon}
        {badge > 0 && <span className={styles.badge}>{badge > BADGE_CAP ? `${BADGE_CAP}+` : badge}</span>}
        {compact && dot && <span className={styles.dot} />}
        {compact && busy && <span className={styles.busyIcon}><Spinner size={10} /></span>}
      </span>
      {!compact && <span className={styles.label}>{label}</span>}
      {!compact && busy && <span className={styles.busy}><Spinner size={14} /></span>}
      {!compact && right !== undefined && right !== null && <span className={styles.right}>{right}</span>}
    </button>
  );
  return compact ? <HoverTooltip body={ariaLabel} side="right">{row}</HoverTooltip> : row;
}

/** The green connected dot, for a row's right side. */
export function FooterDot() {
  return <span className={styles.dotInline} aria-hidden />;
}
