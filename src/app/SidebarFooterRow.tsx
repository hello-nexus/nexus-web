import type { ReactNode } from 'react';
import classNames from 'classnames';
import { Spinner } from '../components/common/Spinner/Spinner';
import { HoverTooltip } from '../components/common/HoverTooltip/HoverTooltip';
import navStyles from '../components/common/Sidebar/Sidebar.module.scss';
import styles from './SidebarFooterRow.module.scss';

const BADGE_CAP = 99;

interface SidebarFooterRowProps {
  icon: ReactNode;
  label: string;
  /** Spoken name: the label plus whatever the right side and the badge say. Doubles as the compact tooltip. */
  ariaLabel: string;
  /** Muted text on the right; expanded sidebar only. */
  right?: ReactNode;
  /** A count: on the right when expanded, an accent dot on the icon when compact; hidden when 0. */
  badge?: number;
  /** A small spinner: on the right when expanded, on the icon when compact. */
  busy?: boolean;
  /** Status dot on the icon, for the compact rail where `right` is hidden. */
  dot?: boolean;
  active?: boolean;
  compact: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/** A footer row built from the nav row's own classes; icon-only with a tooltip on the compact rail. */
export function SidebarFooterRow({ icon, label, ariaLabel, right, badge = 0, dot, busy, active, compact, disabled, onClick }: SidebarFooterRowProps) {
  const trailing = badge > 0 ? (badge > BADGE_CAP ? `${BADGE_CAP}+` : badge) : right;
  const row = (
    <button
      type="button"
      className={classNames(navStyles.item, styles.row, { [navStyles.active]: active, [navStyles.itemCompact]: compact })}
      aria-label={ariaLabel}
      aria-current={active ? 'page' : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <span className={navStyles.icon} aria-hidden>
        {icon}
        {compact && (dot || badge > 0) && <span className={classNames(navStyles.statusIndicator, { [styles.dotGood]: dot })} />}
        {compact && busy && <span className={styles.busyIcon}><Spinner size={10} /></span>}
      </span>
      {!compact && <span className={navStyles.label}>{label}</span>}
      {!compact && busy && <span className={styles.busy}><Spinner size={14} /></span>}
      {!compact && trailing !== undefined && trailing !== null && <span className={styles.right}>{trailing}</span>}
    </button>
  );
  return compact ? <HoverTooltip body={ariaLabel} side="right">{row}</HoverTooltip> : row;
}

/** The green connected dot, for a row's right side. */
export function FooterDot() {
  return <span className={styles.dotInline} aria-hidden />;
}
