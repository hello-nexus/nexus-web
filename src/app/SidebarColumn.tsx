import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import classNames from 'classnames';
import { LayoutDashboard, Pin, PinOff } from 'lucide-react';
import { Sidebar } from '../components/common/Sidebar/Sidebar';
import { useUiSettings, type UiSettingsValue } from '../hooks/useUiSettings';
import type { ServiceState } from '../hooks/useServiceState';
import { useSessionRecents } from '../hooks/useSessionRecents';
import { useTranslation } from '../lib/i18n';
import { SidebarBrand } from './sidebar';
import { PairPhoneButton } from './PairPhoneButton';
import { PAIR_REMOTE_VIEW } from './pairRemoteView';
import { SidebarFooterRow } from './SidebarFooterRow';
import { WINGMAN_APP_KEY, useWingmanFooter } from './useWingmanFooter';
import { WingmanIcon } from '../components/icons/WingmanIcon';
import { SidebarContextMenu } from './SidebarContextMenu';
import { SidebarDevicesSection } from './SidebarDevicesSection';
import { ICON_SIZE } from './sidebarNav';
import { pinZoneBottom } from './sidebarPinZone';
import {
  DASHBOARD_APP_KEY,
  appendRecent,
  getSidebarAppMeta,
  isPinnableAppKey,
  listSidebarAppKeys,
  sanitizePinnedTail,
} from './sidebarApps';
import {
  isMarketplaceRegistryStale,
  loadMarketplaceApps,
  subscribeMarketplaceRegistry,
} from '../widgets/marketplaceRegistry';
import { useCrossZoneDrag } from './CrossZoneDrag';
import { getSettled, setSettled, syncSettledRecents } from './sidebarSettled';
import { subscribeSidebarArrival, type SidebarArrival } from './sidebarArrival';
import styles from '../App.module.scss';

// The four feature-pillar sidebar rows share their key with FeatureKey
// (useUiSettings) verbatim - no separate lookup table needed.
function featureFlagOff(key: string, settings: UiSettingsValue): boolean {
  switch (key) {
    case 'monitoring': return !settings.featureMonitoringEnabled;
    case 'lighting': return !settings.featureLightingEnabled;
    case 'cooling': return !settings.featureCoolingEnabled;
    case 'diagnostics': return !settings.featureDiagnosticsEnabled;
    default: return false;
  }
}

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, i) => key === b[i]);
}

interface ExtraNavItem {
  readonly key: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly href?: string;
}

interface SidebarColumnProps {
  compact: boolean;
  online: boolean;
  serviceState: ServiceState;
  serviceNavActive: string;
  onServiceNavChange: (key: string) => void;
  // Empty in service builds today; rendered as the secondary section
  // (external-link entries like Benchmark).
  portalNav: readonly ExtraNavItem[];
  portalNavActive: string;
  onPortalNavChange: (key: string) => void;
  remoteControlEnabled: boolean;
  phoneSubscribers: number;
  // Device-page routing - surfaced from Dashboard so the sidebar's
  // DEVICES section can both highlight the active device and navigate
  // into a fresh device page on click.
  activeDeviceKey: string;
  onDeviceSelect: (deviceKey: string) => void;
  // Click on the DEVICES section header routes here - the all-devices
  // landing page. Dashboard maps this to the existing DevicesPage.
  onDevicesHeaderClick: () => void;
  devicesHeaderActive: boolean;
  onOpenFirmware: () => void;
}

export function SidebarColumn({
  compact,
  online,
  serviceState,
  serviceNavActive,
  onServiceNavChange,
  portalNav,
  portalNavActive,
  onPortalNavChange,
  remoteControlEnabled,
  phoneSubscribers,
  activeDeviceKey,
  onDeviceSelect,
  onDevicesHeaderClick,
  devicesHeaderActive,
  onOpenFirmware,
}: SidebarColumnProps) {
  const { t } = useTranslation();
  const { settings, update } = useUiSettings();
  // Session-scoped, not a setting: a reopened window keeps the row, a fresh
  // service start does not (see useSessionRecents).
  const { recents: storedRecentsRaw, loaded: recentsLoaded, setRecents: saveStoredRecents } = useSessionRecents(online);
  // An accepted write keeps the settled marker on the list it is settled against; an empty list frees the slot for the open page.
  const setRecents = useCallback((next: string[]) => {
    if (recentsLoaded) {
      if (next.length === 0) setSettled(null);
      else syncSettledRecents(next);
    }
    saveStoredRecents(next);
  }, [recentsLoaded, saveStoredRecents]);
  // The APPS section header IS the Dashboard entry; there's no separate
  // "Dashboard" row. The pinned-apps list below is the user-ordered tail.
  // sanitizePinnedTail() drops unknown / duplicate server keys so a stale
  // or hand-edited prefs blob can't render gaps.
  // The footer row is Wingman's only entry (Pro or not), so no list below may carry it too.
  const wingman = useWingmanFooter(online, serviceNavActive === WINGMAN_APP_KEY);
  const hidden = wingman.show ? WINGMAN_APP_KEY : null;
  const tail = sanitizePinnedTail(settings.pinnedSidebarApps).filter(k => k !== hidden);
  const offTooltip = t('featureDisabled.sidebarTooltip');
  const navItem = (key: string) => {
    const meta = getSidebarAppMeta(key);
    if (!meta) return [];
    return [{ key, label: t(meta.i18nKey), icon: meta.icon, offTooltip: featureFlagOff(key, settings) ? offTooltip : undefined }];
  };
  const items = tail.flatMap(navItem);

  // Right-click context menu state. Held here so the menu portal dismisses
  // on outside click without each row tracking its own open state. `pinned`
  // picks the menu: a pinned row offers Unpin; the recent row or a More menu
  // entry offers Pin.
  const [ctxMenu, setCtxMenu] = useState<{ key: string; x: number; y: number; pinned: boolean } | null>(null);
  const handleItemContextMenu = (key: string, event: React.MouseEvent) => {
    setCtxMenu({ key, x: event.clientX, y: event.clientY, pinned: tail.includes(key) });
  };
  const handleUnpin = (key: string) => {
    update({ pinnedSidebarApps: tail.filter(k => k !== key) });
  };
  // Pinning strips the key from recents: an app never shows both pinned and as
  // the recent row.
  const handlePin = (key: string) => {
    if (!isPinnableAppKey(key) || tail.includes(key)) return;
    update({ pinnedSidebarApps: [...tail, key] });
    setRecents(storedRecentsRaw.filter(k => k !== key));
  };

  // The last unpinned app opened (appendRecent caps the list) is the row above
  // More. The filter guards a list stored before a pin landed.
  const storedRecents = storedRecentsRaw.filter(k => !tail.includes(k) && k !== hidden);
  const recentable = isPinnableAppKey(serviceNavActive) && serviceNavActive !== hidden;
  // The page already appended; a later drag-unpin must not be overridden by it. Honored on a remount only
  // while the freshly loaded list still equals the one it was settled against (a service restart clears it).
  const settledMemo = getSettled();
  const settledActive = settledMemo && (!recentsLoaded || sameOrder(storedRecentsRaw, settledMemo.recents))
    ? settledMemo.active
    : null;
  // Render the just-opened app immediately, a tick before the effect below
  // persists it, so a newly opened app never flashes an empty slot.
  const recents = recentable && !tail.includes(serviceNavActive)
      && settledActive !== serviceNavActive
    ? appendRecent(storedRecents, serviceNavActive)
    : storedRecents;

  // Persists the append once the stored list has loaded, so the page a window
  // opens on is appended to it rather than over it. Depends on the raw arrays:
  // `tail` / `recents` are reallocated every render and would loop.
  useEffect(() => {
    if (!recentsLoaded) return;
    if (!recentable || sanitizePinnedTail(settings.pinnedSidebarApps).includes(serviceNavActive)) {
      setSettled(null);
      return;
    }
    if (settledActive === serviceNavActive) return;
    const next = appendRecent(storedRecentsRaw, serviceNavActive);
    setSettled({ active: serviceNavActive, recents: next });
    if (next !== storedRecentsRaw) saveStoredRecents(next);
  }, [recentsLoaded, recentable, serviceNavActive, settings.pinnedSidebarApps, storedRecentsRaw, saveStoredRecents, settledActive]);

  // Every unpinned app, in the saved order, then the rest by name. The recent
  // row shows above More; the menu lists the others.
  // The marketplace registry is a module-level cache React can't observe;
  // subscribe so an SDK app that finishes loading shows up. Same pattern as
  // PanelWidgetCatalog.
  const forceRender = useReducer((r: number) => r + 1, 0)[1];
  useEffect(() => {
    if (isMarketplaceRegistryStale()) void loadMarketplaceApps();
    return subscribeMarketplaceRegistry(forceRender);
  }, [forceRender]);
  const order = settings.sidebarAppOrder;
  const unpinned = listSidebarAppKeys().filter(key => !tail.includes(key) && key !== hidden);
  // A recent app the catalog doesn't browse (delisted, opened from search).
  for (const key of recents) if (!unpinned.includes(key) && key !== hidden) unpinned.push(key);
  const lowerItems = [
    ...order.filter(key => unpinned.includes(key)).flatMap(navItem),
    ...unpinned.filter(key => !order.includes(key)).flatMap(navItem).sort((a, b) => a.label.localeCompare(b.label)),
  ];
  const recentItems = lowerItems.filter(item => recents.includes(item.key));
  const moreItems = lowerItems.filter(item => !recents.includes(item.key));

  // A drag inside the More menu reorders the unpinned apps. The recent row keeps
  // its slot in the full order; saved keys not rendered right now (registry
  // still loading, app briefly uninstalled) keep a slot at the end.
  const handleMoreReorder = (menuKeys: string[]) => {
    const lowerKeys = lowerItems.map(i => i.key);
    const next = [...menuKeys];
    lowerKeys.forEach((key, i) => { if (recents.includes(key)) next.splice(Math.min(i, next.length), 0, key); });
    if (sameOrder(next, lowerKeys)) return;
    update({ sidebarAppOrder: [...next, ...order.filter(k => !next.includes(k) && !tail.includes(k))] });
  };

  const handleArrange = (pinned: string[]) => {
    if (sameOrder(pinned, tail)) return;
    update({ pinnedSidebarApps: pinned });
    const docked = pinned.find(k => !tail.includes(k));
    const undocked = tail.find(k => !pinned.includes(k));
    if (docked || undocked) {
      const kept = storedRecentsRaw.filter(k => k !== docked);
      setRecents(undocked ? appendRecent(kept, undocked) : kept);
    }
  };

  // Cross-zone drop from the dashboard panel. Published by PanelContent
  // when a pinnable widget enters its drag state; null otherwise.
  const { draggingPinnableType } = useCrossZoneDrag();
  // A docked app page pins before a trailing store row, the way the OEM seed
  // does. Only a row this pin creates slides in; a row already there only
  // shines. The ref settles a replaced arrival's onRevealed, which its own
  // shine will no longer report.
  const [arrival, setArrival] = useState<SidebarArrival | null>(null);
  const arrivalRef = useRef<SidebarArrival | null>(null);
  useEffect(() => subscribeSidebarArrival(next => {
    arrivalRef.current?.onRevealed?.();
    arrivalRef.current = null;
    if (!isPinnableAppKey(next.key)) {
      setArrival(null);
      next.onRevealed?.();
      return;
    }
    const pinned = sanitizePinnedTail(settings.pinnedSidebarApps);
    const pinning = next.enter && !pinned.includes(next.key);
    if (pinning) {
      update({
        pinnedSidebarApps: pinned[pinned.length - 1] === 'store'
          ? [...pinned.slice(0, -1), next.key, 'store']
          : [...pinned, next.key],
      });
      setRecents(storedRecentsRaw.filter(k => k !== next.key));
    }
    const shown = { ...next, enter: pinning };
    arrivalRef.current = shown;
    setArrival(shown);
  }), [settings.pinnedSidebarApps, storedRecentsRaw, update, setRecents]);
  // A sidebar leaving mid-shine (Focus mode) must not strand a waiting modal.
  useEffect(() => () => {
    const pending = arrivalRef.current;
    arrivalRef.current = null;
    pending?.onRevealed?.();
  }, []);
  const handleArrivalDone = () => {
    const done = arrivalRef.current;
    arrivalRef.current = null;
    setArrival(null);
    done?.onRevealed?.();
  };
  const handlePinDrop = (insertionIndex: number) => {
    if (!draggingPinnableType || !isPinnableAppKey(draggingPinnableType)) return;
    if (tail.includes(draggingPinnableType)) return;
    const next = [...tail];
    const idx = Math.max(0, Math.min(insertionIndex, next.length));
    next.splice(idx, 0, draggingPinnableType);
    update({ pinnedSidebarApps: next });
    setRecents(storedRecentsRaw.filter(k => k !== draggingPinnableType));
  };

  return (
    <div className={classNames(styles.sidebarColumn, { [styles.sidebarCompact]: compact })}>
      <SidebarBrand
        compact={compact}
        onLogoClick={() => onServiceNavChange(DASHBOARD_APP_KEY)}
        logoLabel={t('sidebar.section.apps')}
      />
      <Sidebar
        items={items}
        active={serviceNavActive}
        onChange={onServiceNavChange}
        sectionLabel={t('sidebar.section.apps')}
        sectionIcon={<LayoutDashboard size={ICON_SIZE} />}
        onSectionLabelClick={() => onServiceNavChange(DASHBOARD_APP_KEY)}
        sectionLabelActive={serviceNavActive === DASHBOARD_APP_KEY}
        serviceState={serviceState}
        onArrange={handleArrange}
        onItemContextMenu={handleItemContextMenu}
        recentItems={recentItems}
        moreItems={moreItems}
        onMoreReorder={handleMoreReorder}
        moreLabel={t('sidebar.more')}
        compact={compact}
        extraItems={portalNav}
        extraSectionLabel=""
        extraActive={portalNavActive}
        extraOnChange={onPortalNavChange}
        arrival={arrival}
        onArrivalDone={handleArrivalDone}
        afterTail={
          <SidebarDevicesSection
            serviceOnline={online}
            activeDeviceKey={activeDeviceKey}
            compact={compact}
            onSelect={onDeviceSelect}
            onHeaderClick={onDevicesHeaderClick}
            headerActive={devicesHeaderActive}
            onOpenFirmware={onOpenFirmware}
          />
        }
      />
      <div className={styles.sidebarFooter}>
        {wingman.show && (
          <SidebarFooterRow
            icon={<WingmanIcon size={ICON_SIZE} />}
            label={t('wingman.title')}
            ariaLabel={[
              t('wingman.title'),
              wingman.working ? t('common.loading') : '',
              wingman.badge > 0 ? t(wingman.badgeTracked ? 'sidebar.wingman.newFindings' : 'sidebar.wingman.newFindingsPlain', { count: wingman.badge }) : '',
            ].filter(Boolean).join(', ')}
            busy={wingman.working}
            badge={wingman.badge}
            active={serviceNavActive === WINGMAN_APP_KEY}
            compact={compact}
            disabled={!online}
            onClick={() => onServiceNavChange(WINGMAN_APP_KEY)}
          />
        )}
        <PairPhoneButton
          connectedCount={phoneSubscribers}
          remoteEnabled={remoteControlEnabled}
          disabled={!online}
          compact={compact}
          active={serviceNavActive === PAIR_REMOTE_VIEW}
          onClick={() => onServiceNavChange(PAIR_REMOTE_VIEW)}
        />
      </div>
      {ctxMenu && (
        <SidebarContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.pinned ? [
            {
              // eslint-disable-next-line i18next/no-literal-string -- menu item id
              key: 'unpin',
              label: t('sidebar.unpin'),
              icon: <PinOff size={14} />,
              onSelect: () => handleUnpin(ctxMenu.key),
            },
          ] : [
            {
              // eslint-disable-next-line i18next/no-literal-string -- menu item id
              key: 'pin',
              label: t('sidebar.pin'),
              icon: <Pin size={14} />,
              onSelect: () => handlePin(ctxMenu.key),
            },
          ]}
          onClose={() => setCtxMenu(null)}
        />
      )}
      {draggingPinnableType && (
        <SidebarPinDropTarget onDrop={handlePinDrop} />
      )}
    </div>
  );
}

interface SidebarPinDropTargetProps {
  onDrop: (insertionIndex: number) => void;
}

// Listens to the panel widget drag via document-level pointer events
// while it's in flight (mounted only when CrossZoneDragContext publishes
// a draggingPinnableType). Computes an insertion index from the cursor
// position relative to the pinned rows, renders an insertion line at the
// corresponding viewport y, and pins the widget on pointerup when the drop
// landed on the pinned rows. The panel's own
// onDragEnd handles clearing its drag state - this overlay only acts on
// the sidebar side.
function SidebarPinDropTarget({ onDrop }: SidebarPinDropTargetProps) {
  // `position` in fixed (viewport) coordinates so the indicator can render
  // anywhere the cursor lands inside the tail without nesting inside Sidebar.
  // Null (indicator hidden) when the cursor is outside the tail rect.
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const insertionIndexRef = useRef<number | null>(null);
  const onDropRef = useRef(onDrop);
  useEffect(() => { onDropRef.current = onDrop; }, [onDrop]);

  // The panel's onDragEnd invokes this ref BEFORE clearing the drag
  // state, so we can pin even when React 19 flushes the unmount
  // synchronously inside dnd-kit's drag-end handler (which detaches our
  // pointerup listener before the native event reaches it).
  const { dropHandlerRef } = useCrossZoneDrag();

  useEffect(() => {
    const tailEl = document.querySelector<HTMLElement>('[data-sidebar-tail-scroll]');
    if (!tailEl) return;

    // Snapshot row rects once per drag. The tail isn't reordered while
    // a panel drag is in flight, so the rects stay valid; this avoids a
    // querySelectorAll on every pointermove. The zone ends at the last pinned
    // row, so a drop is a pin exactly when it lands where the pinned slots are.
    const tailRect = tailEl.getBoundingClientRect();
    const rects = Array.from(tailEl.querySelectorAll<HTMLElement>('[data-sidebar-row-key]'))
      .filter(el => !el.closest('[data-sidebar-recent]'))
      .map(el => el.getBoundingClientRect());
    const zoneBottom = pinZoneBottom(rects, tailRect);

    const handleMove = (e: PointerEvent) => {
      const inside = e.clientX >= tailRect.left
        && e.clientX <= tailRect.right
        && e.clientY >= tailRect.top
        && e.clientY <= zoneBottom;
      if (!inside) {
        insertionIndexRef.current = null;
        setPosition(null);
        return;
      }
      // Walk row rects: insertion index = count of rows whose midpoint
      // sits above the cursor. The indicator y snaps to the boundary
      // between the two rows the cursor falls between (or to the top /
      // bottom of the tail when at an edge).
      let idx = 0;
      let lineY = tailRect.top;
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        const mid = r.top + r.height / 2;
        if (e.clientY < mid) {
          lineY = r.top - 1;
          break;
        }
        idx = i + 1;
        lineY = r.bottom + 1;
      }
      insertionIndexRef.current = idx;
      setPosition({
        top: lineY,
        left: tailRect.left + 8,
        width: tailRect.width - 16,
      });
    };

    // Synchronous drop committer the panel invokes from its onDragEnd before
    // drag-state cleanup unmounts us. Reads the latest pointermove insertion
    // index; true tells the panel the drop was a pin, not a move.
    dropHandlerRef.current = () => {
      const idx = insertionIndexRef.current;
      if (idx === null) return false;
      onDropRef.current(idx);
      return true;
    };

    document.addEventListener('pointermove', handleMove);
    return () => {
      dropHandlerRef.current = null;
      document.removeEventListener('pointermove', handleMove);
    };
  }, [dropHandlerRef]);

  if (!position) return null;
  return (
    <div
      className={styles.sidebarPinIndicator}
      style={{ top: position.top, left: position.left, width: position.width }}
      aria-hidden="true"
    />
  );
}
