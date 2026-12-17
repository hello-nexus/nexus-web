import { createPortal } from 'react-dom';
import { Check, Lock, OctagonMinus, Pencil } from 'lucide-react';
import { useDroppable } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { useCallback, useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { sizeToSpan } from '../engine/grid';
import { lookupApp } from '../widgets/registry';
import type { DeckEditView } from '../widgets/types';
import { WidgetCellLabel } from '../widgets/common/WidgetCellLabel';
import { PanelDetachedProvider, PanelPreviewProvider } from '../widgets/common/PanelPreviewContext';
import { ErrorBoundary } from '../../components/common/ErrorBoundary/ErrorBoundary';
import { CardDeleteButton } from '../../components/common/CardDeleteButton/CardDeleteButton';
import { MenuArrowButton } from '../../components/common/DeviceCanvas/MenuArrowButton';
import { EditHint } from '../../components/common/EditHint/EditHint';
import { BackgroundSplitHint, type BackgroundMenuPoint } from './BackgroundEditHint';
import { HoverTooltip } from '../../components/common/HoverTooltip/HoverTooltip';
import { useTranslation } from '../../lib/i18n';
import { isOwnControl, useLockNotice } from './useLockNotice';
import { useLongPress } from '../engine/useLongPress';
import { PANEL_CONTEXT_MENU_TRIGGER_MS } from '../engine/usePanelTouchMode';
import type { DragActivation } from '../engine/pointerDragSensor';
import { surfaceSupportsTouch, type PanelLayout, type PanelSurface, type PanelWidget, type PanelConfigValue } from '../types';
import { findWidgetById, readCellMetrics, type DashboardSectionNavigate } from '../engine/panelLayoutHelpers';
import type { EditorDockMotion } from '../editor/panelEditorDock';
import type { ResolvedPanelThemeMode } from '../editor/PanelThemeSettings';
import styles from '../PanelApp.module.scss';
import { usePanelSkinAttrs } from '../../components/common/ThemeScope/PanelSkinScope';

// A container React renders into but never places itself, so moving it moves
// its subtree without remounting it.
function createHost(): HTMLDivElement {
  const el = document.createElement('div');
  el.className = styles.cellHost;
  return el;
}

// appendChild, not moveBefore: a re-inserted host is restyled from scratch, so
// no CSS transition runs across the move, as with the remount this replaces.
function moveHost(parent: HTMLElement, host: HTMLElement): void {
  if (host.parentNode !== parent) parent.appendChild(host);
}

// Highlights the cells the dragged widget would land on if dropped now.
// Reads currentOverIdRef + the active widget's size to compute the
// (col, row, colSpan, rowSpan) rect on the current page. Accent-tinted;
// `invalid` switches to the bad tint so a refused drop telegraphs
// before release instead of silently snapping back.
export function DragTargetHighlight({
  pageId,
  activeWidgetId,
  paginatedLayout,
  overIdSignal,
  overIdRef,
  invalid = false,
}: {
  pageId: string;
  activeWidgetId: string;
  paginatedLayout: PanelLayout;
  overIdSignal: number;
  overIdRef: { current: string | null };
  invalid?: boolean;
}) {
  void overIdSignal;
   
  const overId = overIdRef.current;
  if (!overId) return null;
  // Find active widget for its size.
  let active: PanelWidget | undefined;
  for (const p of paginatedLayout.pages) {
    const w = p.widgets.find(w => w.id === activeWidgetId);
    if (w) { active = w; break; }
  }
  if (!active) return null;
  const span = sizeToSpan(active.size);

  // Resolve the over id to a target (col, row, pageId).
  let targetCol = -1;
  let targetRow = -1;
  let targetPageId: string | null = null;
  if (overId.startsWith('empty:')) {
    const rest = overId.slice(6);
    const lastColon = rest.lastIndexOf(':');
    if (lastColon < 0) return null;
    const middleColon = rest.lastIndexOf(':', lastColon - 1);
    if (middleColon < 0) return null;
    targetPageId = rest.slice(0, middleColon);
    targetCol = Number.parseInt(rest.slice(middleColon + 1, lastColon), 10);
    targetRow = Number.parseInt(rest.slice(lastColon + 1), 10);
  } else {
    for (const p of paginatedLayout.pages) {
      const w = p.widgets.find(w => w.id === overId);
      if (w) { targetPageId = p.id; targetCol = w.col; targetRow = w.row; break; }
    }
  }
   
  if (targetPageId !== pageId) return null;
  if (!Number.isFinite(targetCol) || !Number.isFinite(targetRow)) return null;
  if (targetCol < 0 || targetRow < 0) return null;

  const tint = invalid ? 'var(--bad)' : 'var(--accent)';
  return (
    <div
      aria-hidden="true"
      data-panel-drop-target={`${targetCol}:${targetRow}`}
      style={{
        gridColumn: `${targetCol + 1} / span ${span.cols}`,
        gridRow: `${targetRow + 1} / span ${span.rows}`,
        pointerEvents: 'none',
        background: `color-mix(in srgb, ${tint} 18%, transparent)`,
        outline: `2px dashed color-mix(in srgb, ${tint} 80%, transparent)`,
        outlineOffset: '-2px',
        borderRadius: 'var(--radius)',
        zIndex: 1,
      }}
    />
  );
}

export function EmptyCellDroppable({ pageId, col, row }: { pageId: string; col: number; row: number }) {
  // Invisible 1x1 drop target at the empty cell. Pointer-events stay enabled
  // for the collision detector; feedback comes from the DragOverlay clone.
  const id = `empty:${pageId}:${col}:${row}`;
  const { setNodeRef } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      data-panel-empty-cell-id={id}
      aria-hidden="true"
      style={{
        gridColumn: `${col + 1} / span 1`,
        gridRow: `${row + 1} / span 1`,
        pointerEvents: 'none',
      }}
    />
  );
}

// A mouse click focuses the badge button too, which would leave it showing after
// the pointer moved to another widget; only keyboard focus keeps it up.
function keyboardFocused(el: EventTarget): boolean {
  try {
    return el instanceof Element && el.matches(':focus-visible');
  } catch {
    return false;
  }
}

// Restricted mode: keyboard and synthetic clicks must not reach a blocked widget's controls; Tab still moves past.
function swallowClick(e: React.MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
}

export function PanelTouchCell({
  widget,
  deviceId,
  surface,
  deviceTouch,
  rearranging,
  pressHint = false,
  dimmed = false,
  editorDockMotion = null,
  editorDockPortal = null,
  dragOverlaySlot = null,
  flash = false,
  entrance = false,
  isDragSource = false,
  resizeMotion = false,
  selectedSlot,
  onSelectSlot,
  editView,
  onEditViewChange,
  onUpdate,
  editorPreview = false,
  movable: movableProp,
  locked = false,
  lockActivationFor,
  onLockDragChange,
  clickthrough = false,
  inert = false,
  restricted = false,
  onContextMenu,
  cellPointers,
  onSimulatorClick,
  editHint = false,
  backgroundSplit,
  onEditBackground,
  resizeSelected = false,
  immersiveOnLoad = false,
  previewLayout = null,
  onSectionNavigate,
  onConfigureWidget,
  onEnterImmersiveWidget,
  moreActions,
}: {
  widget: PanelWidget;
  deviceId?: string;
  surface?: PanelSurface;
  deviceTouch?: boolean;
  rearranging: boolean;
  pressHint?: boolean;
  dimmed?: boolean;
  editorDockMotion?: EditorDockMotion | null;
  editorDockPortal?: HTMLElement | null;
  dragOverlaySlot?: HTMLElement | null;
  flash?: boolean;
  entrance?: boolean;
  isDragSource?: boolean;
  resizeMotion?: boolean;
  selectedSlot?: number;
  onSelectSlot?: (slot: number) => void;
  editView?: DeckEditView;
  onEditViewChange?: (view: DeckEditView) => void;
  onUpdate?: (config: Record<string, PanelConfigValue>) => void;
  editorPreview?: boolean;
  // Overrides the touch rule: the device-page preview drags on any multi-widget panel.
  movable?: boolean;
  // A locked widget registers no drag.
  locked?: boolean;
  // How a press starts a move here; a locked widget is pulled the same way.
  lockActivationFor?: (pointerType: string) => DragActivation;
  // True while a locked widget is being pulled, so the host keeps delivering input outside its rects.
  onLockDragChange?: (active: boolean) => void;
  clickthrough?: boolean;
  // Restricted mode: the widget renders but takes no input; a tap on the cell still reaches the host.
  inert?: boolean;
  // Restricted mode on any cell: a hold or drag attempt shows the lock feedback.
  restricted?: boolean;
  onContextMenu: (e: React.MouseEvent) => void;
  cellPointers: {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerUp: (e: React.PointerEvent) => void;
    onPointerCancel: (e: React.PointerEvent) => void;
    onClickCapture?: (e: React.MouseEvent) => void;
  };
  onSimulatorClick?: () => void;
  editHint?: boolean;
  // Single-widget preview: the hover notice splits into Edit widget and Edit background.
  backgroundSplit?: 'stacked' | 'side';
  onEditBackground?: (point: BackgroundMenuPoint) => void;
  // The tile in resize mode: its drag starts on distance, not a hold.
  resizeSelected?: boolean;
  // Device-page preview: this is the widget the panel opens immersive on load.
  // Hovering the cell frames it and names the mark.
  immersiveOnLoad?: boolean;
  previewLayout?: PanelLayout | null;
  onSectionNavigate?: DashboardSectionNavigate;
  onConfigureWidget?: (widget: PanelWidget) => void;
  onEnterImmersiveWidget?: (widget: PanelWidget) => void;
  // Home dashboard only: a hover corner badge that opens the widget's context
  // menu at the button. Omitted on every other surface.
  moreActions?: { open: boolean; onOpen: (x: number, y: number) => void; onClose: () => void };
}) {
  const { t } = useTranslation();
  const def = lookupApp(widget.type);
  const span = sizeToSpan(widget.size);
  // A blocked cell reads as locked: a drag attempt pulls it, and a tap, click or key press nudges it, with the same notice.
  const lockedLook = locked || inert || restricted;
  // dnd-kit must already be tracking pointerdowns when the long-press fires,
  // or a hold+drag can't convert to a sort-drag (it only tracks via its own
  // onPointerDown). Disable only during transitional motion states where a
  // drag would fight the in-flight animation.
  const {
    attributes, listeners, setNodeRef,
    isDragging,
  } = useSortable({
    id: widget.id,
    disabled: Boolean(editorDockMotion) || Boolean(resizeMotion) || lockedLook,
  });

  // Home dashboard "More actions" badge: shown while the cell is hovered or
  // focused, centered on the visible card (the .cell surface).
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [cardEl, setCardEl] = useState<HTMLElement | null>(null);

  const lockNotice = useLockNotice(lockedLook, lockActivationFor);
  // A hold on a cell, not on one of its own controls, nudges it like a drag attempt.
  const holdPress = useLongPress(() => lockNotice.pulse(), PANEL_CONTEXT_MENU_TRIGGER_MS, { allowMouse: true });
  const onInertKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab' || e.key === 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === ' ') lockNotice.pulse();
  };
  const onInertClick = (e: React.MouseEvent) => {
    lockNotice.handlers.onClickCapture(e);
    const pulled = e.isPropagationStopped();
    swallowClick(e);
    if (!pulled) lockNotice.pulse();
  };
  const lockDragging = lockNotice.dragging;
  useEffect(() => {
    if (!lockDragging) return undefined;
    onLockDragChange?.(true);
    return () => onLockDragChange?.(false);
  }, [lockDragging, onLockDragChange]);

  // The cell renders into cellHost and its card + label into contentHost, so
  // the editor dock and the drag overlay move the live widget instead of
  // mounting a second one. Each anchor renders before the portal it places,
  // so its host is in the document when the widget's layout effects run.
  const [cellHost] = useState(createHost);
  const [contentHost] = useState(createHost);
  // The docked cell lives in a panel-root-level container: inside the pager
  // track, whose transform on page 2+ is the containing block, its
  // `position: fixed` would land offscreen.
  const cellTarget = editorDockMotion ? editorDockPortal : null;
  const contentTarget = isDragSource ? dragOverlaySlot : null;
  const placeCell = useCallback((anchor: HTMLElement | null) => {
    if (anchor) moveHost(cellTarget ?? anchor, cellHost);
  }, [cellHost, cellTarget]);
  const placeContent = useCallback((anchor: HTMLElement | null) => {
    const home = anchor?.parentElement;
    if (home) moveHost(contentTarget ?? home, contentHost);
  }, [contentHost, contentTarget]);
  useEffect(() => () => {
    cellHost.remove();
    contentHost.remove();
  }, [cellHost, contentHost]);

  // Explicit grid placement: widgets sit at their stored (col, row),
  // gaps are honored. CSS Grid is 1-indexed.
  const gridColumn = `${widget.col + 1} / span ${span.cols}`;
  const gridRow = `${widget.row + 1} / span ${span.rows}`;

  // State-based drag projection. PanelContent recomputes previewLayout when
  // the over target moves; each cell looks up its preview position, computes
  // the pixel delta from its committed (col, row), and translates via inline
  // style (CSS transition animates the slide). Not dnd-kit's strategy/transform
  // path - the over is a non-sortable empty-cell droppable that useSortable's
  // memoization doesn't re-fire for.
  const previewWidget = previewLayout
    ? findWidgetById(previewLayout, widget.id)
    : null;
  let previewDx = 0;
  let previewDy = 0;
  if (previewWidget && !isDragging
    && (previewWidget.col !== widget.col || previewWidget.row !== widget.row)) {
    const root = typeof document !== 'undefined'
      ? document.querySelector<HTMLElement>('[data-surface]')
      : null;
    const metrics = readCellMetrics(root);
    if (metrics) {
      const stride = metrics.cellSize + metrics.gap;
      const rowStride = metrics.rowSize + metrics.gap;
      previewDx = Math.round((previewWidget.col - widget.col) * stride);
      previewDy = Math.round((previewWidget.row - widget.row) * rowStride);
    }
  }
  const previewTransform = previewDx !== 0 || previewDy !== 0
    ? `translate3d(${previewDx}px, ${previewDy}px, 0)`
    : undefined;
  const previewTransition = 'transform 220ms cubic-bezier(0.25, 1, 0.5, 1)';

  if (!def) {
    // usePanelLayout's reconciler keeps an app:<id> placement its registry
    // cannot vouch for yet, so reaching here means (a) the registry has not
    // loaded or has gone past its freshness window, or (b) a built-in type was
    // renamed/removed mid-session. Render a blank placeholder, not an
    // "unknown:" box; a later normalize against a current registry decides.
    return (
      <div
        className={styles.cellWrap}
        style={{
          gridColumn,
          gridRow,
          '--panel-span-cols': span.cols,
          '--panel-span-rows': span.rows,
        } as CSSProperties}
      />
    );
  }

  const Comp = def.Widget;
  const labelText = t(def.meta.i18nKey) || widget.type;
  const wrapStyle = {
    gridColumn,
    gridRow,
    '--panel-span-cols': span.cols,
    '--panel-span-rows': span.rows,
    '--panel-cell-col': widget.col,
    '--panel-cell-row': widget.row,
    '--panel-editor-dock-cols': span.cols,
    '--panel-editor-dock-rows': span.rows,
    ...editorDockMotion?.style,
  } as CSSProperties;

  // A cell that can't be drag-edited (by default: no touch input) renders in place
  // and skips the hosts' portal setup.
  const movable = movableProp ?? (!surface || surfaceSupportsTouch(surface, deviceTouch));
  const hosted = (content: ReactNode) => (movable
    ? <><span ref={placeContent} hidden />{createPortal(content, contentHost)}</>
    : content);
  const placed = (node: ReactNode) => (!movable ? node : (
    <>
      <div ref={placeCell} className={styles.cellHost} />
      {createPortal(node, cellHost)}
      {editorDockMotion && (
        <div
          data-panel-widget-slot-id={widget.id}
          className={styles.cellSlotPlaceholder}
          style={{ gridColumn, gridRow }}
          aria-hidden="true"
        />
      )}
    </>
  ));

  if (rearranging) {
    return placed(
      <div
        ref={setNodeRef}
        data-panel-widget-id={widget.id}
        data-panel-cell-col={widget.col}
        data-panel-cell-row={widget.row}
        data-panel-cell-col-span={span.cols}
        data-panel-cell-row-span={span.rows}
        data-clickthrough={clickthrough ? 'true' : undefined}
        className={`${styles.cellWrap} ${dimmed ? styles.cellContextDimmed : ''} ${isDragSource ? styles.cellDragSource : ''} ${flash ? styles.cellFlash : ''} ${entrance ? styles.cellEntrance : ''}`}
        style={{
          ...wrapStyle,
          // Make-room transform comes from previewLayout, not from dnd-kit's
          // strategy. The transition animates the slide WHILE a drag is live;
          // on drop previewLayout clears, so the transform snaps to 0 (no
          // transition) in the same paint the committed (col,row) lands.
          // Otherwise the base jumps to the new slot while the stale transform
          // animates back to 0, overshooting past the cell (the drag flinch).
          transform: !isDragging ? previewTransform : undefined,
          transition: previewLayout ? previewTransition : 'none',
          zIndex: isDragging ? 50 : undefined,
        } as CSSProperties}
        onContextMenu={onContextMenu}
        {...attributes}
        {...listeners}
      >
        {hosted(
          <>
            <div className={`panel-card ${styles.cell}`} data-size={widget.size} data-widget-type={widget.type}>
              <div className={styles.cellScaler} style={{ pointerEvents: 'none' }}>
                <Comp widget={widget} deviceId={deviceId} surface={surface} deviceTouch={deviceTouch} />
              </div>
            </div>
            <div className={styles.cellLabelStrip}>
              <WidgetCellLabel label={labelText} />
            </div>
          </>,
        )}
      </div>,
    );
  }

  // Compose cellPointers (tap + long-press menu + press feedback) with
  // dnd-kit's onPointerDown so one press fires both: cellPointers arms the
  // menu's long-press timer, dnd-kit's PointerSensor arms the drag-activation
  // delay. Intent (tap / long-press / long-press-then-drag) is disambiguated
  // by which timer fires and whether movement follows.
  const dragMotionActive = Boolean(editorDockMotion) || Boolean(resizeMotion);
  const composedPointerHandlers = dragMotionActive ? { onClickCapture: inert ? onInertClick : undefined } : {
    ...cellPointers,
    onPointerMove: (e: React.PointerEvent) => {
      cellPointers.onPointerMove(e);
      if (restricted) holdPress.onPointerMove(e);
      lockNotice.handlers.onPointerMove(e);
    },
    onPointerUp: (e: React.PointerEvent) => {
      holdPress.onPointerUp();
      // A pulled locked widget was dragged, not tapped, and a hold that showed the notice is no tap either.
      const held = holdPress.firedRef.current;
      if (lockNotice.handlers.up(e) || held) cellPointers.onPointerCancel(e);
      else cellPointers.onPointerUp(e);
    },
    onPointerCancel: (e: React.PointerEvent) => {
      holdPress.onPointerCancel();
      cellPointers.onPointerCancel(e);
      lockNotice.handlers.end();
    },
    onLostPointerCapture: lockNotice.handlers.onLostPointerCapture,
    onClickCapture: (e: React.MouseEvent) => {
      cellPointers.onClickCapture?.(e);
      if (e.isPropagationStopped()) return;
      if (inert) onInertClick(e);
      else lockNotice.handlers.onClickCapture(e);
    },
    onPointerDown: (e: React.PointerEvent) => {
      cellPointers.onPointerDown(e);
      holdPress.firedRef.current = false;
      const primaryPress = e.isPrimary !== false && (e.pointerType !== 'mouse' || e.button === 0);
      if (restricted && primaryPress && !isOwnControl(e.target, e.currentTarget as Element)) holdPress.onPointerDown(e);
      lockNotice.handlers.onPointerDown(e);
      // Skip dnd-kit activation in scroll regions inside widgets (cellPointers
      // already bails there). Else a 500ms hold inside a scroll list would
      // start a sort-drag.
      const target = e.target;
      if (target instanceof Element && target.closest('[data-panel-scrollable="true"]')) return;
      listeners?.onPointerDown?.(e);
    },
  };
  const cellNode = (
    <div
      ref={dragMotionActive ? undefined : setNodeRef}
      data-panel-widget-id={widget.id}
      data-panel-cell-col={widget.col}
      data-panel-cell-row={widget.row}
      data-panel-cell-col-span={span.cols}
      data-panel-cell-row-span={span.rows}
      data-cell-state={editorDockMotion ? 'docked' : undefined}
      data-clickthrough={clickthrough && !editorDockMotion ? 'true' : undefined}
      data-edit-hint={editHint ? 'true' : undefined}
      data-lock-notice={lockNotice.visible ? 'true' : undefined}
      data-resize-selected={resizeSelected ? 'true' : undefined}
      data-immersive-on-load={immersiveOnLoad ? 'true' : undefined}
      className={`${styles.cellWrap} ${editorDockMotion ? styles.cellEditorDocked : ''} ${resizeMotion ? styles.cellResizeMotion : ''} ${editorDockMotion?.phase === 'closing' ? styles.cellEditorDockClosing : ''} ${dimmed ? styles.cellContextDimmed : ''} ${flash ? styles.cellFlash : ''} ${entrance ? styles.cellEntrance : ''}`}
      style={{
        ...wrapStyle,
        // Make-room transform comes from previewLayout, not dnd-kit's strategy.
        // The DragOverlay floats the active widget; this shifts displaced
        // siblings aside (transition animates the slide). previewLayout clears
        // on drop, so the transform snaps to 0 (transition 'none') in the same
        // paint the committed (col,row) lands. Otherwise the base jumps while
        // the stale transform animates back, overshooting (the drag flinch).
        transform: lockNotice.offset ? `translate3d(${lockNotice.offset.x}px, ${lockNotice.offset.y}px, 0)` : !dragMotionActive && !isDragging ? previewTransform : undefined,
        transition: dragMotionActive ? undefined : previewLayout || lockNotice.settling ? previewTransition : 'none',
        // Hold the z-index bump until rearrange visuals are on. dnd-kit sets
        // isDragging=true at the long-press mark before any movement; popping
        // the cell above the context menu then would fight that menu.
        zIndex: !dragMotionActive && isDragging && rearranging ? 50 : undefined,
      }}
      onContextMenu={dragMotionActive ? e => e.preventDefault() : onContextMenu}
      onClick={onSimulatorClick}
      onKeyDownCapture={inert ? onInertKey : undefined}
      data-restricted-inert={inert ? 'true' : undefined}
      onPointerEnter={moreActions ? () => setHovered(true) : undefined}
      onPointerLeave={moreActions ? () => setHovered(false) : undefined}
      onFocus={moreActions ? e => setFocused(keyboardFocused(e.target)) : undefined}
      onBlur={moreActions ? () => setFocused(false) : undefined}
      {...(dragMotionActive ? {} : attributes)}
      {...composedPointerHandlers}
    >
      {hosted(
        <>
          <div
            ref={setCardEl}
            className={`panel-card ${styles.cell} ${pressHint ? styles.cellPressHint : ''}`}
            data-size={widget.size}
            data-widget-type={widget.type}
          >
            <div className={styles.cellScaler} data-testid={inert ? 'restricted-inert-scaler' : undefined} style={inert ? { pointerEvents: 'none' } : undefined}>
              <Comp
                widget={widget}
                deviceId={deviceId}
                surface={surface}
                deviceTouch={deviceTouch}
                selectedSlot={selectedSlot}
                onSelectSlot={onSelectSlot}
                editView={editView}
                onEditViewChange={onEditViewChange}
                onUpdate={onUpdate}
                editorPreview={editorPreview}
                onSectionNavigate={onSectionNavigate}
                onConfigure={onConfigureWidget ? () => onConfigureWidget(widget) : undefined}
                onEnterImmersive={onEnterImmersiveWidget ? () => onEnterImmersiveWidget(widget) : undefined}
              />
            </div>
            {editHint && backgroundSplit && onEditBackground ? (
              <BackgroundSplitHint orientation={backgroundSplit} round={widget.size === '2x2round'} widgetHalf onActivate={onEditBackground} />
            ) : editHint && <EditHint className={styles.cellEditHint} label={t('panel.widget.editWidget')} />}
            {lockedLook && (restricted
              ? <EditHint className={styles.cellLockNotice} icon={OctagonMinus} label={t('devices.y70.restrictedMode')} />
              : <EditHint className={styles.cellLockNotice} icon={Lock} label={t('panel.widget.locked')} />)}
            {immersiveOnLoad && <div className={styles.cellImmersiveFrame} aria-hidden="true" />}
          </div>
          {immersiveOnLoad && (
            <div className={styles.cellImmersiveFrameLabel}>{t('panel.editor.immersiveOnLoad')}</div>
          )}
          <div className={styles.cellLabelStrip}>
            <WidgetCellLabel label={labelText} />
          </div>
          {moreActions && (hovered || focused || moreActions.open) && !editorDockMotion && !resizeSelected && !isDragging && (
            <MenuArrowButton
              variant="corner"
              anchor={cardEl}
              label={t('lighting.devices.moreActions')}
              tooltip={t('lighting.devices.moreActions')}
              open={moreActions.open}
              onOpen={moreActions.onOpen}
              onClose={moreActions.onClose}
            />
          )}
        </>,
      )}
    </div>
  );

  return placed(cellNode);
}

// Non-interactive panel cell for the add-widget catalog. Reuses the exact
// grid placement, card, content scaler, and label-strip the live panel uses,
// so the catalog inherits the panel's scaling and label sizing instead of a
// bespoke preview. Placed by (col, row) the catalog packs via appendWidget.
export interface CatalogCellDrag {
  ref: (el: HTMLElement | null) => void;
  transform: string | undefined;
  transition: string | undefined;
  listeners: Record<string, unknown> | undefined;
  dragging: boolean;
}

const BlankPreview = () => null;

export function PanelCatalogCell({
  widget,
  surface,
  deviceTouch,
  label,
  selected = false,
  disabled = false,
  disabledHint,
  onClick,
  showLabel = true,
  addedStage = null,
  onEditAdded,
  onPointerLeave,
  drag,
  previewStyle,
  previewScope,
  detached = false,
  quietFailure = false,
  notes,
  onRename,
  renameAriaLabel,
  onDelete,
  deleteAriaLabel,
}: {
  widget: PanelWidget;
  /** A widget that fails to render leaves an empty tile instead of the crash report, for a small thumbnail. */
  quietFailure?: boolean;
  /** Short notes under the name, for a tile that needs them. */
  notes?: readonly string[];
  /** Optional hover rename button at the thumbnail's top left. */
  onRename?: () => void;
  renameAriaLabel?: string;
  /** Optional hover delete button at the thumbnail's top right. */
  onDelete?: () => void;
  deleteAriaLabel?: string;
  /** Runs the widget for real (live data, working controls) but attached to no placement, instead of the inert catalog preview. */
  detached?: boolean;
  /** Applied to the preview alone, for a host whose chrome is not drawn in the panel's font. */
  previewStyle?: CSSProperties;
  /** Skin attributes and theme vars for the card alone, for a host outside a panel skin scope whose name strip keeps the app look. */
  previewScope?: { attrs: Readonly<Record<string, string>>; style: CSSProperties };
  surface?: PanelSurface;
  deviceTouch?: boolean;
  label: string;
  selected?: boolean;
  /** No room on the target grid: dimmed, unactivatable, out of the tab order. */
  disabled?: boolean;
  /** Why a disabled card cannot be added: a hover tooltip, and its accessible description. */
  disabledHint?: string;
  onClick?: () => void;
  /** Presentational mounts (marketing phone mock) drop the name strip. */
  showLabel?: boolean;
  /**
   * Post-add confirmation over this card's preview: 'added' is the checkmark
   * beat, 'edit' the follow-up that points at the widget's settings. Desktop
   * catalog only; it stays up until the pointer leaves the card, which is also
   * what re-arms a second add of the same widget.
   */
  addedStage?: 'added' | 'edit' | null;
  onEditAdded?: () => void;
  onPointerLeave?: () => void;
  /** Sortable wiring when the catalog reorders its cards (single-widget playlist). */
  drag?: CatalogCellDrag;
}) {
  const { t } = useTranslation();
  const hintId = useId();
  const def = lookupApp(widget.type);
  const span = sizeToSpan(widget.size);
  // A quiet tile whose widget is unknown still draws, blank, so it stays selectable.
  if (!def && !quietFailure) return null;
  const hint = disabled ? disabledHint : undefined;
  // Prefer a static preview facet so streaming-data tiles (monitoring) show
  // frozen mock data in the catalog instead of animating live.
  const Comp = def ? (detached ? def.Widget : def.Preview ?? def.Widget) : BlankPreview;
  // One activation path for click and keyboard: while the post-add overlay is
  // up the card adds nothing - the 'edit' beat opens the placed widget, and a
  // second add needs the overlay dismissed first (pointer out, or focus away).
  const activate = () => {
    if (addedStage) {
      if (addedStage === 'edit') onEditAdded?.();
      return;
    }
    onClick?.();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (onClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      activate();
    }
  };
  const cardEl = (
    <div className={`panel-card ${styles.cell}`} data-size={widget.size} data-widget-type={widget.type}>
      <div className={styles.cellScaler} style={detached ? previewStyle : { ...previewStyle, pointerEvents: 'none' }}>
        <ErrorBoundary label={widget.type} fallback={quietFailure ? null : undefined}>
          <PanelPreviewProvider value={!detached}>
            <PanelDetachedProvider value={detached}>
              <Comp widget={widget} surface={surface} deviceTouch={deviceTouch} />
            </PanelDetachedProvider>
          </PanelPreviewProvider>
        </ErrorBoundary>
      </div>
      {addedStage && (
        <div className={styles.cellAdded} data-stage={addedStage} aria-hidden="true">
          <div className={styles.cellAddedContent}>
            {addedStage === 'added' ? (
              <>
                <Check className={styles.cellAddedIcon} />
                <span className={styles.cellAddedLabel}>{t('panel.add.added')}</span>
              </>
            ) : (
              <>
                <Pencil className={styles.cellAddedIcon} />
                <span className={styles.cellAddedLabel}>{t('panel.widget.editWidget')}</span>
              </>
            )}
          </div>
        </div>
      )}
      {onRename && (
        <CardDeleteButton
          className={styles.catalogRenameBtn}
          onDelete={onRename}
          ariaLabel={renameAriaLabel ?? label}
          icon={<Pencil size={11} strokeWidth={2.5} aria-hidden />}
        />
      )}
      {onDelete && (
        <CardDeleteButton
          className={styles.catalogDeleteBtn}
          onDelete={onDelete}
          ariaLabel={deleteAriaLabel ?? t('common.delete')}
        />
      )}
    </div>
  );
  const card = (
    <div
      ref={drag?.ref}
      {...drag?.listeners}
      data-panel-widget-id={widget.id}
      data-panel-catalog=""
      className={[
        styles.cellWrap,
        detached ? '' : styles.catalogCell,
        previewScope ? styles.catalogCellScoped : '',
        selected ? styles.catalogCellSelected : '',
        disabled ? styles.catalogCellDisabled : '',
        drag?.dragging ? styles.catalogCellDragging : '',
      ].filter(Boolean).join(' ')}
      style={{
        gridColumn: `${widget.col + 1} / span ${span.cols}`,
        gridRow: `${widget.row + 1} / span ${span.rows}`,
        '--panel-span-cols': span.cols,
        '--panel-span-rows': span.rows,
        transform: drag?.transform,
        transition: drag?.transition,
      } as CSSProperties}
      // Presentational mounts (no onClick, e.g. the marketing phone mock)
      // must not put a focusable no-op button in the tab order. A disabled
      // card keeps role=button so aria-disabled reads as a real disabled
      // control, but leaves the tab order and drops its handlers.
      role={onClick ? 'button' : undefined}
      tabIndex={onClick && !disabled ? 0 : -1}
      aria-label={label}
      aria-pressed={selected || undefined}
      aria-disabled={disabled || undefined}
      aria-describedby={hint ? hintId : undefined}
      onClick={disabled ? undefined : activate}
      onKeyDown={disabled ? undefined : onKeyDown}
      // pointerleave covers touch and pen (a tap's implicit release) as well as
      // the mouse; blur is the keyboard equivalent of moving off the card.
      onPointerLeave={onPointerLeave}
      onBlur={onPointerLeave}
    >
      {previewScope ? (
        <div
          className="panel-root"
          {...previewScope.attrs}
          data-preview-skin=""
          style={{ ...previewScope.style, display: 'contents' }}
        >
          {cardEl}
        </div>
      ) : cardEl}
      {showLabel && (
        <div className={styles.cellLabelStrip}>
          <WidgetCellLabel label={label} />
          {notes?.map(note => <div key={note} className={styles.cellBadge}>{note}</div>)}
        </div>
      )}
      {hint && <span id={hintId} className={styles.cellHint}>{hint}</span>}
    </div>
  );
  return hint ? <HoverTooltip body={hint}>{card}</HoverTooltip> : card;
}

// Renders inside @dnd-kit's DragOverlay (portaled to body). Carries the panel
// CSS context so theme tokens + the panel-card class chain apply to the
// dragged cell's own content, which PanelTouchCell moves into this slot.
export function PanelDragOverlayCell({
  widget,
  surface,
  themeStyle,
  themeMode,
  fixedWidth,
  fixedHeight,
  showLabels = true,
  flush = false,
  onSlot,
}: {
  widget: PanelWidget;
  surface?: PanelSurface;
  themeStyle: CSSProperties;
  themeMode: ResolvedPanelThemeMode;
  fixedWidth?: number;
  fixedHeight?: number;
  showLabels?: boolean;
  // Widget padding at 0%: the grid's cards are square, so the clone must be too.
  flush?: boolean;
  onSlot: (slot: HTMLElement, attached: boolean) => void;
}) {
  const skinAttrs = usePanelSkinAttrs();
  const slotRef = useCallback((slot: HTMLDivElement) => {
    onSlot(slot, true);
    return () => onSlot(slot, false);
  }, [onSlot]);
  const span = sizeToSpan(widget.size);
  if (!lookupApp(widget.type)) return null;
  return (
    <div
      className={`panel-root ${styles.dragOverlayHost}`}
      {...skinAttrs}
      data-theme={themeMode}
      data-surface={surface}
      // Portaled to body, so it can't inherit the panel root's labels-off state
      // - mirror it here or the dragged clone shows a label the grid hides.
      data-show-widget-labels={showLabels ? 'true' : 'false'}
      data-widget-padding={flush ? 'none' : undefined}
      style={themeStyle}
    >
      <div
        ref={slotRef}
        data-panel-drag-overlay=""
        className={`${styles.cellWrap} ${styles.dragOverlayCell}`}
        style={{
          width: fixedWidth ? `${fixedWidth}px` : undefined,
          height: fixedHeight ? `${fixedHeight}px` : undefined,
          '--panel-span-cols': span.cols,
          '--panel-span-rows': span.rows,
        } as CSSProperties}
      />
    </div>
  );
}
