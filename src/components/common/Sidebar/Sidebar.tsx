import { type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import classNames from 'classnames';
import {
  DndContext, type DragEndEvent,
  PointerSensor, KeyboardSensor, useSensor, useSensors, closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext, type SortingStrategy, useSortable,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis, restrictToParentElement } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { useReadOnly } from '../../../lib/readOnlyContext';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';
import { NexusControlOffIcon } from '../NexusControlOffIcon/NexusControlOffIcon';
import { SidebarMore } from './SidebarMore';
import type { ServiceState } from '../../../hooks/useServiceState';
import type { SidebarArrival } from '../../../app/sidebarArrival';
import { SEPARATOR_ID, arrangedPinned } from './sidebarArrange';
import styles from './Sidebar.module.scss';

interface NavItem {
  readonly key: string;
  readonly label: string;
  readonly icon: ReactNode;
  // Pre-resolved tooltip; when set, renders the same disabled glyph as a device row's Nexus Control off (SidebarDevicesSection).
  readonly offTooltip?: string;
}

interface ExtraNavItem {
  readonly key: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly href?: string;
}

interface SidebarProps {
  items: readonly NavItem[];
  active: string;
  onChange: (key: string) => void;
  // Text of the section header rendered above `items`. When
  // `onSectionLabelClick` is also provided the header is a button with the
  // same active accent treatment as a selected item (APPS = dashboard).
  sectionLabel: string;
  // Icon rendered in the header row's nav-row icon slot (grid for APPS,
  // usb for DEVICES). Same 18px lucide glyph the nav rows use.
  sectionIcon?: ReactNode;
  onSectionLabelClick?: () => void;
  sectionLabelActive?: boolean;
  serviceState: ServiceState;
  headerSlot?: ReactNode;
  compact?: boolean;
  extraItems?: readonly ExtraNavItem[];
  extraSectionLabel?: string;
  extraActive?: string;
  extraOnChange?: (key: string) => void;
  // Fires with the new pinned order after a drop. When omitted, rows are non-sortable.
  onArrange?: (pinned: string[]) => void;
  // Optional context-menu hook fired by a right-click on a pinned row, the recent row or a More menu entry.
  onItemContextMenu?: (key: string, event: React.MouseEvent) => void;
  // The last unpinned app opened: a plain row between the pinned rows and More.
  recentItems?: readonly NavItem[];
  // The other unpinned apps, in display order, listed in the More menu.
  moreItems?: readonly NavItem[];
  moreLabel?: string;
  // Fires with the new menu order after a drag inside the More menu.
  onMoreReorder?: (keys: string[]) => void;
  // Optional content rendered inside the scrollable region after the
  // items. Used by SidebarColumn to slot the DEVICES section below
  // APPS so both share one scroll context.
  afterTail?: ReactNode;
  // A freshly docked app page: its row slides in and shines.
  arrival?: SidebarArrival | null;
  onArrivalDone?: () => void;
}

// Per-row status dot - same logic for sortable & locked rows. Suppressed on
// a row carrying offTooltip: lighting/cooling status polling deliberately
// keeps running while a feature is disabled (so re-enable can restore it),
// and the off-badge is the only indicator that row should show.
function rowStatus(item: NavItem, state: ServiceState): { show: boolean; pulsing: boolean } {
  if (item.offTooltip) return { show: false, pulsing: false };
  const key = item.key;
  const coolActive = key === 'cooling'
    && ((state.cooling?.activeCurveFanCount ?? 0) + (state.cooling?.manualFans ?? 0)) > 0;
  const coolCalibrating = key === 'cooling' && state.cooling?.calibrating;
  const lightActive = key === 'lighting' && state.lighting?.running;
  const lightScanning = key === 'lighting' && state.lighting?.scanning;
  const show = Boolean(coolActive || coolCalibrating || lightActive || lightScanning);
  const pulsing = Boolean(coolCalibrating || lightScanning);
  return { show, pulsing };
}

interface RowProps {
  item: NavItem;
  active: boolean;
  compact: boolean;
  serviceState: ServiceState;
  onClick: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  // Marks the recent row so the dashboard widget pin zone skips it: it is not a pinned slot.
  recent?: boolean;
  arrival?: SidebarArrival;
  onArrivalDone?: () => void;
}

// dnd-kit attachments: the node ref and transform go on the row's shell, the
// activator attributes and listeners on its button.
interface SortableAttachments {
  setNodeRef: (node: HTMLElement | null) => void;
  setActivatorNodeRef: (node: HTMLElement | null) => void;
  attributes: React.HTMLAttributes<HTMLElement>;
  listeners: React.DOMAttributes<HTMLElement>;
  style: React.CSSProperties;
  isDragging: boolean;
}

function SidebarRow({
  item, active, compact, serviceState, onClick, onContextMenu, recent, arrival, onArrivalDone, sortable,
}: RowProps & { sortable?: SortableAttachments }) {
  const { show, pulsing } = rowStatus(item, serviceState);
  const button = (
    <button
      ref={sortable?.setActivatorNodeRef}
      type="button"
      className={classNames(styles.item, {
        [styles.active]: active,
        [styles.itemCompact]: compact,
        [styles.itemDragging]: sortable?.isDragging,
        [styles.itemArriving]: arrival?.enter,
      })}
      onClick={onClick}
      onContextMenu={onContextMenu}
      aria-label={compact ? item.label : undefined}
      data-assist-allow="true"
      data-sidebar-row-key={item.key}
      data-sidebar-recent={recent ? 'true' : undefined}
      {...sortable?.attributes}
      {...sortable?.listeners}
    >
      <span className={styles.icon}>
        {item.icon}
        {show && (
          <span className={classNames(styles.statusIndicator, { [styles.statusPulsing]: pulsing })} />
        )}
      </span>
      {!compact && <span className={styles.label}>{item.label}</span>}
      {!compact && item.offTooltip && <NexusControlOffIcon label={item.offTooltip} />}
      {arrival && (
        <span
          key={arrival.nonce}
          className={classNames(styles.shine, { [styles.shineAfterEnter]: arrival.enter })}
          style={{ animationIterationCount: arrival.shines }}
          onAnimationEnd={onArrivalDone}
          aria-hidden="true"
        />
      )}
    </button>
  );
  return (
    <div
      ref={sortable?.setNodeRef}
      className={classNames(styles.rowShell, {
        [styles.rowShellArriving]: arrival?.enter,
      })}
      style={sortable?.style}
    >
      <div className={styles.rowShellInner}>
        {compact ? <HoverTooltip body={item.label} side="right">{button}</HoverTooltip> : button}
      </div>
    </div>
  );
}

// Must match .tailScroll's --tail-gap.
const TAIL_GAP_PX = 2;

// verticalListSortingStrategy derives each shifted item's travel from its own
// rect gap to its neighbor. One uniform stride - the dragged row's slot -
// moves every shifted row by exactly one slot.
const uniformVerticalStrategy: SortingStrategy = ({ activeIndex, activeNodeRect, index, rects, overIndex }) => {
  const activeRect = rects[activeIndex] ?? activeNodeRect;
  if (!activeRect) return null;
  const stride = activeRect.height + TAIL_GAP_PX;
  if (index === activeIndex) {
    const overRect = rects[overIndex];
    if (!overRect) return null;
    return { x: 0, y: overRect.top - activeRect.top, scaleX: 1, scaleY: 1 };
  }
  if (index > activeIndex && index <= overIndex) return { x: 0, y: -stride, scaleX: 1, scaleY: 1 };
  if (index < activeIndex && index >= overIndex) return { x: 0, y: stride, scaleX: 1, scaleY: 1 };
  return null;
};

function SortableRow(props: RowProps) {
  const readOnly = useReadOnly();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: props.item.key, disabled: readOnly });
  const style: React.CSSProperties = {
    // Translate only: dnd-kit scales the dragged row to the rect it hovers.
    transform: CSS.Translate.toString(transform),
    transition,
    // Render in-place instead of cloning into a DragOverlay - every row
    // shares one parent, so the dragged row never remounts and the cursor
    // stays anchored to the row the user grabbed.
    zIndex: isDragging ? 1 : undefined,
    opacity: isDragging ? 0.85 : undefined,
  };
  return (
    <SidebarRow
      {...props}
      sortable={{
        setNodeRef,
        setActivatorNodeRef,
        attributes,
        listeners: readOnly ? {} : (listeners ?? {}),
        style,
        isDragging,
      }}
    />
  );
}

// The separator rides in the sortable list as an undraggable item: a row dropped on it crosses into the slot beside it.
function SortableSeparator() {
  const { setNodeRef, transform, transition } =
    useSortable({ id: SEPARATOR_ID, disabled: { draggable: true, droppable: false } });
  return (
    <div
      ref={setNodeRef}
      className={styles.recentSeparator}
      data-sidebar-recent="true"
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-hidden="true"
    />
  );
}

export function Sidebar({
  items, active, onChange, sectionLabel, sectionIcon, onSectionLabelClick, sectionLabelActive,
  serviceState,
  headerSlot, compact = false,
  extraItems, extraSectionLabel, extraActive, extraOnChange,
  onArrange, onItemContextMenu,
  recentItems,
  moreItems,
  moreLabel,
  onMoreReorder,
  afterTail,
  arrival,
  onArrivalDone,
}: SidebarProps) {
  const tail = items;
  const sortable = Boolean(onArrange);
  const tailKeys = tail.map(i => i.key);
  const recent = recentItems ?? [];
  const recentKeys = recent.map(i => i.key);
  const hasMore = Boolean(moreItems && moreItems.length > 0);
  // The separator shows whenever the More row or a recent row does.
  const showSeparator = recentKeys.length > 0 || hasMore;
  const sortableKeys = showSeparator ? [...tailKeys, SEPARATOR_ID, ...recentKeys] : tailKeys;

  // PointerSensor with a 5px activation distance lets a plain click fire
  // navigation; the user has to actually drag to start a sort. KeyboardSensor
  // is wired so screen-reader users can reorder via the standard
  // SortableKeyboardCoordinates protocol (space to grab, arrows to move).
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = ({ active: dragged, over }: DragEndEvent) => {
    if (!over || !onArrange) return;
    const pinned = arrangedPinned(sortableKeys, String(dragged.id), String(over.id));
    if (pinned) onArrange(pinned);
  };

  const readOnly = useReadOnly();
  const rowProps = (item: NavItem): RowProps => ({
    item,
    active: item.key === active,
    compact,
    serviceState,
    arrival: arrival?.key === item.key ? arrival : undefined,
    onArrivalDone,
    onClick: () => onChange(item.key),
    onContextMenu: !readOnly && onItemContextMenu ? (e) => {
      e.preventDefault();
      onItemContextMenu(item.key, e);
    } : undefined,
  });

  const renderMore = () => hasMore && moreItems && (
    <SidebarMore
      items={moreItems}
      activeKey={active}
      compact={compact}
      label={moreLabel ?? ''}
      onSelect={onChange}
      onItemContextMenu={onItemContextMenu}
      onReorder={onMoreReorder}
    />
  );

  const renderRecent = () => showSeparator && (
    <>
      <div className={styles.recentSeparator} data-sidebar-recent="true" aria-hidden="true" />
      {recent.map(item => <SidebarRow key={item.key} {...rowProps(item)} recent />)}
    </>
  );

  const renderExtra = () => {
    if (!extraItems || extraItems.length === 0) return null;
    return (
      <div className={styles.extraGroup}>
        {!compact && extraSectionLabel && (
          <div className={classNames(styles.sectionLabel, styles.extraSectionLabel)}>
            {extraSectionLabel}
          </div>
        )}
        {extraItems.map((item) => {
          if (item.href) {
            const link = (
              <a
                key={item.key}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className={classNames(styles.item, { [styles.itemCompact]: compact })}
                aria-label={compact ? item.label : undefined}
              >
                <span className={styles.icon}>{item.icon}</span>
                {!compact && <span className={styles.label}>{item.label}</span>}
                {!compact && <ExternalLink size={12} className={styles.externalIcon} />}
              </a>
            );
            return compact ? (
              <HoverTooltip key={item.key} body={item.label} side="right">{link}</HoverTooltip>
            ) : link;
          }
          const isActive = item.key === extraActive;
          const button = (
            <button
              key={item.key}
              type="button"
              className={classNames(styles.item, {
                [styles.active]: isActive,
                [styles.itemCompact]: compact,
              })}
              onClick={() => extraOnChange?.(item.key)}
              data-assist-allow="true"
              aria-label={compact ? item.label : undefined}
            >
              <span className={styles.icon}>{item.icon}</span>
              {!compact && <span className={styles.label}>{item.label}</span>}
            </button>
          );
          return compact ? (
            <HoverTooltip key={item.key} body={item.label} side="right">{button}</HoverTooltip>
          ) : button;
        })}
      </div>
    );
  };

  // The section header (APPS / DEVICES landing) reuses the nav row chrome -
  // full-width button with the same hover/active highlight as every other row.
  // A small faint .headerChip around the icon + label marks it as a heading
  // without replacing that highlight. Compact collapses to the icon with a
  // tooltip, exactly like the nav rows.
  const renderSectionHeader = () => {
    if (!sectionLabel) return null;
    if (!onSectionLabelClick) {
      return !compact ? <div className={styles.sectionLabel}>{sectionLabel}</div> : null;
    }
    const btn = (
      <button
        type="button"
        className={classNames(styles.item, {
          [styles.active]: sectionLabelActive,
          [styles.itemCompact]: compact,
        })}
        onClick={onSectionLabelClick}
        data-assist-allow="true"
        aria-label={sectionLabel}
        aria-pressed={sectionLabelActive}
      >
        <span className={styles.headerChip}>
          <span className={styles.icon}>{sectionIcon}</span>
          {!compact && <span className={styles.label}>{sectionLabel}</span>}
        </span>
      </button>
    );
    return compact ? <HoverTooltip body={sectionLabel} side="right">{btn}</HoverTooltip> : btn;
  };

  return (
    <div className={classNames(styles.nav, { [styles.navCompact]: compact })}>
      {headerSlot && (
        <div className={classNames(styles.serviceHeader, { [styles.serviceHeaderCompact]: compact })}>
          {headerSlot}
        </div>
      )}
      {sortable ? (
        <div className={styles.tailScroll} data-sidebar-tail-scroll="true">
          {renderSectionHeader()}
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis, restrictToParentElement]}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={sortableKeys} strategy={uniformVerticalStrategy}>
              {tail.map(item => <SortableRow key={item.key} {...rowProps(item)} />)}
              {showSeparator && <SortableSeparator />}
              {recent.map(item => <SortableRow key={item.key} {...rowProps(item)} recent />)}
            </SortableContext>
          </DndContext>
          {renderMore()}
          {afterTail}
        </div>
      ) : (
        <div className={styles.tailScroll}>
          {renderSectionHeader()}
          {tail.map(item => <SidebarRow key={item.key} {...rowProps(item)} />)}
          {renderRecent()}
          {renderMore()}
          {afterTail}
        </div>
      )}

      {renderExtra()}
    </div>
  );
}
