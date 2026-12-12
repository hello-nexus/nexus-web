import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from '../Card/Card';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';
import styles from './StatTile.module.scss';

/**
 * A boxed value + label pair for a stat-tile row (Steam's per-game
 * drilldown, Frames' game detail) - a bounded Card per stat, matching the
 * benchmark results page's subsystem cards. One shared component so every
 * stat-tile grid in the app reads identically.
 *
 * `heading` adds a caption above the value. `clamp` keeps the tile one height
 * whatever the text: the value stays on one line and the label is cut at two
 * lines, with the full label in a hover tooltip when `fullLabel` differs (community-sourced names make
 * the length unbounded). `onClick` makes the tile a keyboard-reachable button.
 */
export function StatTile({ label, value, valueColor, heading, fullLabel, ariaLabel, clamp, onClick, className, icon }: {
  label: string;
  value: string;
  valueColor?: string;
  heading?: string;
  /** The untruncated label for the tooltip, when `label` was shortened. */
  fullLabel?: string;
  /** Accessible name of a clickable tile: the heading, value and full label in one phrase. */
  ariaLabel?: string;
  clamp?: boolean;
  onClick?: () => void;
  className?: string;
  /** A leading glyph above the value; a clickable tile then also shows a trailing chevron. */
  icon?: ReactNode;
}) {
  const labelNode = <span className={`${styles.statTileLabel} ${clamp ? styles.clamped : ''}`}>{label}</span>;
  return (
    <Card compact className={`${styles.statTile} ${clamp ? styles.fixed : ''} ${className ?? ''}`} onClick={onClick} ariaLabel={ariaLabel}>
      {icon && (
        <span className={styles.statTileTop} aria-hidden="true">
          <span className={styles.statTileIcon}>{icon}</span>
          {onClick && <ChevronRight size={16} className={styles.statTileChevron} />}
        </span>
      )}
      {heading && <span className={styles.statTileHeading}>{heading}</span>}
      <span className={`${styles.statTileValue} ${clamp ? styles.valueOneLine : ''}`} style={valueColor ? { color: valueColor } : undefined}>{value}</span>
      {clamp && fullLabel !== undefined && fullLabel !== label ? <HoverTooltip body={fullLabel}>{labelNode}</HoverTooltip> : labelNode}
    </Card>
  );
}
