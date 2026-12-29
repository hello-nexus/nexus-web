import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Home, Lock, Monitor, Pencil, Pin, PinOff, Plus, Scaling, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { HoverTooltip } from '../../../components/common/HoverTooltip/HoverTooltip';
import { SIZE_ICONS } from './SizeIcons';
import { isShortWide, type ShortWideGrid } from '../../engine/shortWide';
import type { PanelSurface, PanelWidgetSize } from '../../types';
import styles from './WidgetContextMenu.module.scss';
import { usePanelSkinAttrs } from '../../../components/common/ThemeScope/PanelSkinScope';

interface WidgetContextMenuProps {
  x: number;
  y: number;
  // The widget rows (size picker, Edit) show only when their props are given; the preview's background menu gives none.
  currentSize?: PanelWidgetSize;
  sizes?: PanelWidgetSize[];
  hasConfig?: boolean;
  // Widget name, shown as the first row. The row runs onImmersive when set, else onOpen, else it is a plain title.
  title?: string;
  surface?: PanelSurface;
  // The widget grid at the chosen widget size; the short, wide menu needs a strip grid.
  grid?: ShortWideGrid;
  themeMode?: 'dark' | 'light';
  themeStyle?: CSSProperties;
  onResize?: (size: PanelWidgetSize) => void;
  // Starts corner-drag resize mode; the caller offers it only where the widget has more than one size to snap to.
  onResizeMode?: () => void;
  // Panel dock: keeps the widget on the top or bottom edge of every page.
  docked?: boolean;
  // Another widget already holds the panel's dock.
  dockTaken?: boolean;
  onToggleDock?: () => void;
  onEdit?: () => void;
  // Omitted on menus that are not about a widget (the preview's background menu): no Remove row.
  onRemove?: () => void;
  // Plain action rows under the name row, for menus whose actions are not widget actions.
  items?: { key: string; label: string; icon: LucideIcon; onSelect: () => void }[];
  // Optional - what the name row does when the widget has an ImmersiveComponent
  // and the current orientation is supported. Caller owns the gating.
  onImmersive?: () => void;
  // Web View only, each offered while its history step or return home applies.
  onWebBack?: () => void;
  onWebForward?: () => void;
  onWebHome?: () => void;
  // Dashboard only: the active display panels a copy of the widget can be added to.
  displayTargets?: { id: string; name: string; number: string }[];
  onAddToDisplay?: (displayId: string) => void;
  // Opens the add-widget catalog; offered on panels edited with a mouse.
  onAddWidget?: () => void;
  // Optional - only shown when the widget is one of the pinnable desktop
  // apps (matches isPinnableAppKey in app/sidebarAppKeys) AND isn't already
  // pinned. Pins this widget's "app page" onto the desktop sidebar.
  onPinToSidebar?: () => void;
  // Inverse of onPinToSidebar; shown when the widget is already pinned.
  // Click removes the sidebar entry. Caller wires one of the two, never both.
  onUnpinFromSidebar?: () => void;
  // When provided, renders an "Always on top" item with a checkmark reflecting `alwaysOnTop`.
  alwaysOnTop?: boolean;
  // Shown but inert: the panel's background does not allow it.
  alwaysOnTopDisabled?: boolean;
  onToggleAlwaysOnTop?: () => void;
  // Opens the panel menu from a widget, for panels whose empty space passes clicks through.
  onOpenPanelActions?: () => void;
  // Panel-wide widget lock. When onToggleLock is provided the menu renders a checked
  // "Lock widgets" row; while `locked`, the edit and resize items are hidden.
  locked?: boolean;
  onToggleLock?: () => void;
  // Opens the widget's page or editor in the app; the name row becomes this action where the widget has one
  // and no immersive view. Beside onImmersive it shows as a plain Open item.
  onOpen?: () => void;
  // Dashboard order: Edit, Resize and Remove sit last, under the display and sidebar items.
  widgetItemsLast?: boolean;
  onClose: () => void;
}

export function WidgetContextMenu({
  x, y,
  currentSize, sizes = [],
  hasConfig = false,
  title,
  surface,
  grid,
  themeMode = 'dark',
  themeStyle,
  onResize, onResizeMode, docked, dockTaken, onToggleDock, onEdit, onRemove, items, onImmersive, onWebBack, onWebForward, onWebHome,
  displayTargets, onAddToDisplay, onAddWidget,
  onPinToSidebar, onUnpinFromSidebar,
  onOpenPanelActions,
  onOpen,
  widgetItemsLast,
  onClose,
  alwaysOnTop,
  alwaysOnTopDisabled,
  onToggleAlwaysOnTop,
  locked,
  onToggleLock,
}: WidgetContextMenuProps) {
  const skinAttrs = usePanelSkinAttrs();
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const [pos, setPos] = useState({ x, y });
  const [origin, setOrigin] = useState({ x: 18, y: 18 });
  const [closing, setClosing] = useState(false);

  const requestClose = useCallback(() => {
    if (closeTimerRef.current) return;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 120);
  }, [onClose]);

  // Short, wide panel: up to the widget scale, capped by the height, never below the chrome scale.
  const widgetScale = Number((themeStyle as Record<string, unknown> | undefined)?.['--panel-scale']);
  const shortWide = surface !== 'phone' && surface !== 'desktop' && widgetScale > 0 && isShortWide(window.innerWidth / widgetScale, window.innerHeight / widgetScale, grid);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return undefined;
    const measure = () => {
      const safeInsets = readSafeAreaInsets();
      el.style.removeProperty('--_menu-scale');
      if (shortWide && el.offsetHeight > 0) {
        const chromeScale = Number.parseFloat(getComputedStyle(el).getPropertyValue('--_menu-scale')) || 1;
        const fitScale = (window.innerHeight - safeInsets.top - safeInsets.bottom) / el.offsetHeight;
        el.style.setProperty('--_menu-scale', String(Math.max(chromeScale, Math.min(widgetScale, fitScale))));
      }
      // A synchronous read sees the open keyframe's first frame, which is
      // smaller than the resting box. Only an !important declaration outranks a
      // running animation, so pin the resting transform for the read; the
      // animation itself is untouched (no restart, safe while closing).
      el.style.setProperty('transform', 'scale(var(--_menu-scale))', 'important');
      const rect = el.getBoundingClientRect();
      el.style.removeProperty('transform');
      // The painted (scaled) menu is what must stay on screen.
      let px = x;
      let py = y;
      if (px + rect.width > window.innerWidth - safeInsets.right) px = window.innerWidth - rect.width - safeInsets.right;
      if (py + rect.height > window.innerHeight - safeInsets.bottom) py = window.innerHeight - rect.height - safeInsets.bottom;
      if (px < safeInsets.left) px = safeInsets.left;
      if (py < safeInsets.top) py = safeInsets.top;
      // transform-origin is in unscaled px and scaling about it moves the painted
      // edge, so the layout box is offset to keep the painted box at (px, py).
      const sx = el.offsetWidth > 0 ? rect.width / el.offsetWidth : 1;
      const sy = el.offsetHeight > 0 ? rect.height / el.offsetHeight : 1;
      const ox = clamp((x - px) / sx, 16, el.offsetWidth - 16);
      const oy = clamp((y - py) / sy, 16, el.offsetHeight - 16);
      const nx = px + ox * (sx - 1);
      const ny = py + oy * (sy - 1);
      // Measure-then-position: useLayoutEffect reads the rendered menu rect
      // and commits clamped coordinates before paint, so no off-screen flash.

      setPos(prev => (prev.x === nx && prev.y === ny ? prev : { x: nx, y: ny }));
      setOrigin(prev => (prev.x === ox && prev.y === oy ? prev : { x: ox, y: oy }));
    };
    measure();
    // Rows added or removed while open change the height the scale must fit.
    if (!shortWide || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [x, y, shortWide, widgetScale]);

  useEffect(() => {
    const handler = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        requestClose();
      }
    };
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('pointerdown', handler, true);
    window.addEventListener('keydown', keyHandler);
    return () => {
      window.removeEventListener('pointerdown', handler, true);
      window.removeEventListener('keydown', keyHandler);
    };
  }, [requestClose]);

  useEffect(() => () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
    }
  }, []);

  const runAndClose = useCallback((action: () => void) => {
    action();
    requestClose();
  }, [requestClose]);

  const editItems = (
    <>
      {hasConfig && onEdit && !locked && (
        <button type="button" className={styles.item} onClick={() => runAndClose(onEdit)}>
          <Pencil size={14} />
          <span>{t('panel.widget.menu.edit')}</span>
        </button>
      )}

      {onResizeMode && !locked && (
        <button type="button" className={styles.item} onClick={() => runAndClose(onResizeMode)}>
          <Scaling size={14} />
          <span>{t('panel.widget.menu.resize')}</span>
        </button>
      )}

      {onToggleDock && !locked && (
        <button
          type="button"
          className={dockTaken ? `${styles.item} ${styles.itemTwoLine}` : styles.item}
          disabled={dockTaken}
          onClick={() => runAndClose(onToggleDock)}
        >
          {docked ? <PinOff size={14} /> : <Pin size={14} />}
          <span className={styles.itemText}>
            <span>{t(docked ? 'panel.widget.menu.undock' : 'panel.widget.menu.dock')}</span>
            {dockTaken && <span className={styles.itemSub}>{t('panel.dock.taken')}</span>}
          </span>
        </button>
      )}
    </>
  );
  const hasMiddleItems = Boolean((onImmersive && onOpen) || (onAddToDisplay && displayTargets?.length) || onPinToSidebar || onUnpinFromSidebar);

  const nameAction = onImmersive ?? onOpen;

  const menuStyle = {
    ...themeStyle,
    left: pos.x,
    top: pos.y,
    '--menu-origin-x': `${origin.x}px`,
    '--menu-origin-y': `${origin.y}px`,
  } as CSSProperties;

  return (
    <div
      ref={menuRef}
      className={`panel-root ${styles.menu} ${styles.menuAutoWidth}`}
      {...skinAttrs}
      data-skin-part="surface"
      data-theme={themeMode}
      data-surface={surface}
      data-state={closing ? 'closing' : 'open'}
      data-panel-hit="true"
      style={menuStyle}
    >
      {(title || onImmersive) && (
        <>
          {nameAction ? (
            <button type="button" className={`${styles.item} ${styles.nameRow}`} aria-label={title ? t('featureDisabled.widget.open', { feature: title }) : t('panel.widget.menu.immersive')} onClick={() => runAndClose(nameAction)}>
              <span className={styles.nameLabel}>{title}</span>
              <ArrowUpRight size={15} className={styles.nameChevron} aria-hidden />
            </button>
          ) : (
            <div role="presentation" className={`${styles.nameRow} ${styles.nameRowStatic}`}>
              <span className={styles.nameLabel}>{title}</span>
            </div>
          )}
          <div className={styles.divider} />
        </>
      )}

      {items && items.length > 0 && (
        <>
          {items.map(({ key, label, icon: Icon, onSelect }) => (
            <button key={key} type="button" className={styles.item} onClick={() => runAndClose(onSelect)}>
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </>
      )}

      {(onWebBack || onWebForward || onWebHome) && (
        <>
          {onWebBack && (
            <button type="button" className={styles.item} onClick={() => runAndClose(onWebBack)}>
              <ArrowLeft size={14} />
              <span>{t('panel.widget.web-view.back')}</span>
            </button>
          )}
          {onWebForward && (
            <button type="button" className={styles.item} onClick={() => runAndClose(onWebForward)}>
              <ArrowRight size={14} />
              <span>{t('panel.widget.web-view.forward')}</span>
            </button>
          )}
          {onWebHome && (
            <button type="button" className={styles.item} onClick={() => runAndClose(onWebHome)}>
              <Home size={14} />
              <span>{t('panel.widget.web-view.home')}</span>
            </button>
          )}
          <div className={styles.divider} />
        </>
      )}

      {sizes.length > 1 && onResize && !locked && (
        <>
          <div className={styles.sizeRow}>
            {sizes.map(size => {
              const Icon = SIZE_ICONS[size];
              const active = size === currentSize;
              return (
                <HoverTooltip key={size} body={size} side="top">
                  <button
                    type="button"
                    className={`${styles.sizeBtn} ${active ? styles.sizeBtnActive : ''}`}
                    onClick={() => runAndClose(() => onResize(size))}
                    aria-label={size}
                  >
                    {Icon ? <Icon width={18} height={18} /> : size}
                  </button>
                </HoverTooltip>
              );
            })}
          </div>
          <div className={styles.divider} />
        </>
      )}

      {!widgetItemsLast && editItems}

      {onImmersive && onOpen && (
        <button type="button" className={styles.item} onClick={() => runAndClose(onOpen)}>
          <ArrowUpRight size={14} />
          <span>{t('openInApp.open')}</span>
        </button>
      )}

      {onAddToDisplay && displayTargets?.map(target => (
        <button key={target.id} type="button" className={styles.item} onClick={() => runAndClose(() => onAddToDisplay(target.id))}>
          <Monitor size={14} />
          <span>{displayTargets.length > 1 ? t('panel.widget.menu.addToDisplayNamed', { name: t('displays.numberedName', { name: target.name, n: target.number }) }) : t('panel.widget.menu.addToDisplay')}</span>
        </button>
      ))}

      {onPinToSidebar && (
        <button type="button" className={styles.item} onClick={() => runAndClose(onPinToSidebar)}>
          <Pin size={14} />
          <span>{t('sidebar.pin')}</span>
        </button>
      )}

      {onUnpinFromSidebar && (
        <button type="button" className={styles.item} onClick={() => runAndClose(onUnpinFromSidebar)}>
          <PinOff size={14} />
          <span>{t('sidebar.unpin')}</span>
        </button>
      )}

      {widgetItemsLast && hasMiddleItems && <div className={styles.divider} />}
      {widgetItemsLast && editItems}

      {onRemove && (
        <button type="button" className={`${styles.item} ${styles.itemDanger}`} onClick={() => runAndClose(onRemove)}>
          <Trash2 size={14} />
          <span>{t('panel.widget.menu.remove')}</span>
        </button>
      )}

      {/* Groups in order: widget items, view toggles, panel-wide items; a divider only between non-empty groups. */}
      {(onToggleLock || onToggleAlwaysOnTop) && <div className={styles.divider} />}

      {onToggleLock && (
        <button
          type="button"
          className={`${styles.item} ${locked ? styles.itemChecked : ''}`}
          onClick={() => runAndClose(onToggleLock)}
        >
          <Lock size={14} />
          <span>{t('panel.widget.menu.lockWidgets')}</span>
          {locked && <Check size={14} className={styles.itemCheck} />}
        </button>
      )}

      {onToggleAlwaysOnTop && (
        <button
          type="button"
          className={`${styles.item} ${alwaysOnTop ? styles.itemChecked : ''}`}
          disabled={alwaysOnTopDisabled}
          onClick={() => runAndClose(onToggleAlwaysOnTop)}
        >
          <Pin size={14} />
          <span>{t('panel.widget.menu.alwaysOnTop')}</span>
          {alwaysOnTop && <Check size={14} className={styles.itemCheck} />}
        </button>
      )}

      {(onAddWidget || onOpenPanelActions) && <div className={styles.divider} />}

      {onAddWidget && (
        <button type="button" className={styles.item} onClick={() => runAndClose(onAddWidget)}>
          <Plus size={14} />
          <span>{t('panel.widget.menu.addWidget')}</span>
        </button>
      )}

      {onOpenPanelActions && (
        <button type="button" className={styles.item} onClick={() => runAndClose(onOpenPanelActions)}>
          <SlidersHorizontal size={14} />
          <span>{t('panel.actions.label')}</span>
        </button>
      )}
    </div>
  );
}

function clamp(value: number, min: number, max: number) {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

// Resolves env(safe-area-inset-*) to actual pixel values via a temporary
// padding probe. Reading the values off a custom property doesn't work:
// unregistered custom properties hold the raw token stream, so
// getComputedStyle returns the literal "max(8px, env(...))" string.
// Padding is a typed length property and its computed value is fully
// resolved, so we can parseFloat it. 8px floor matches the panel's
// own --panel-safe-* convention.
function readSafeAreaInsets(): { top: number; right: number; bottom: number; left: number } {
  const fallback = { top: 8, right: 8, bottom: 8, left: 8 };
  if (typeof document === 'undefined') return fallback;
  const probe = document.createElement('div');
  probe.style.cssText = [
    'position: fixed',
    'top: 0',
    'left: 0',
    'visibility: hidden',
    'pointer-events: none',
    'padding-top: max(8px, env(safe-area-inset-top))',
    'padding-right: max(8px, env(safe-area-inset-right))',
    'padding-bottom: max(8px, env(safe-area-inset-bottom))',
    'padding-left: max(8px, env(safe-area-inset-left))',
  ].join(';');
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const out = {
    top: parseFloat(cs.paddingTop) || fallback.top,
    right: parseFloat(cs.paddingRight) || fallback.right,
    bottom: parseFloat(cs.paddingBottom) || fallback.bottom,
    left: parseFloat(cs.paddingLeft) || fallback.left,
  };
  document.body.removeChild(probe);
  return out;
}
