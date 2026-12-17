import { useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { restrictToParentElement } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { Plus } from 'lucide-react';
import { Notice } from '../../components/common/Notice/Notice';
import { ChipGroup } from '../../components/common/ChipGroup/ChipGroup';
import { SearchInput } from '../../components/common/SearchInput/SearchInput';
import { usePersistentState } from '../../hooks/usePersistentState';
import { useRecentWidgets } from '../../hooks/useUiSettings';
import { useTranslation } from '../../lib/i18n';
import { hostedDisplayKeyboard, singleWidgetSurfaceSize, surfaceSupportsTextInput, type ForcedGrid, type PanelLayout, type PanelSurface, type PanelWidget, type PanelWidgetSize } from '../types';
import { sizeToSpan } from '../engine/grid';
import { catalogRowSizeForGlass } from './catalogTileAspect';
import { PHONE_WIDGET_REFERENCE_CELL } from '../engine/panelGrid';
import { appendWidget } from '../engine/panelLayoutOps';
import { flowTiles } from './catalogFlow';
import { getCatalogEntries, pickerSizeFor, sizesForSurface, appAvailableForSurface } from '../widgets/registry';
import {
  getMarketplaceListing,
  isMarketplaceRegistryStale,
  loadMarketplaceApps,
  marketplaceIdFromType,
  subscribeMarketplaceRegistry,
} from '../../widgets/marketplaceRegistry';
import { isSideLoadedListing, isWingmanListing } from '../../widgets/origin';
import { DEV_TOOLS } from '../../lib/devTools';
import { PanelCatalogCell, type CatalogCellDrag } from '../dnd/PanelDragCells';
import { splitPanelFontStyle } from '../theme/panelFont';
import { playlistDisplayOrder } from '../engine/widgetPlaylist';
import { SIZE_ICONS } from '../widgets/common/SizeIcons';
import panelStyles from '../PanelApp.module.scss';
import styles from './PanelWidgetCatalog.module.scss';
import { usePanelSkinAttrs, type PanelSkinAttributes } from '../../components/common/ThemeScope/PanelSkinScope';

// The catalog IS a panel grid. The column count is a multiple of 4 sized so
// each cell lands near this target, then widgets pack row-major via the panel's
// appendWidget and render through the panel's own cell (PanelCatalogCell) - same
// scaling, label sizing, and fill as the live panel. Tune for tile size: a
// narrow add-widget sheet lands on 4 columns (like the phone panel); wider
// device-page panes step up to 8 / 12.
const CATALOG_TARGET_CELL = 100;

// Separation between catalog tiles, on both axes. Wider than the live panel's
// grid gap - the catalog is a browsing surface - but a single value, so spans
// stay additive: a 4x4 tile covers exactly what two stacked 2x2s do.
const CATALOG_GRID_GAP = 12;

// Browse-size preference: which of the common 2x2/4x2 pair the catalog
// previews (and inserts) when the widget supports it on the surface.
// Widgets without the preferred size keep their own shape.
const CATALOG_SIZE_KEY = 'nexus.catalog.preferredSize';
type CatalogPreferredSize = '2x2' | '4x2';

const TwoByTwoIcon = SIZE_ICONS['2x2'];
const FourByTwoIcon = SIZE_ICONS['4x2'];

// Icon-only chips; the size tokens ride as aria-labels, identical across
// locales. The shared glyphs draw inside a square viewBox, which visually
// shrinks the 4x2's wide footprint at chip scale - the viewBox overrides
// crop each glyph to its drawn bounds so the 4x2 renders wider than tall.
const SIZE_PREF_ICONS = {
  '2x2': <TwoByTwoIcon width={16} height={16} viewBox="2 2 28 28" aria-hidden="true" />,
  '4x2': <FourByTwoIcon width={21} height={16} viewBox="0 4 32 24" aria-hidden="true" />,
} as const;

const SIZE_PREF_KEYS: readonly CatalogPreferredSize[] = ['2x2', '4x2'];

type CatalogEntry = ReturnType<typeof getCatalogEntries>[number];

// On beta/prod `meta.listed === false` delists an app (built-in delisted
// inline, SDK app derived from the marketplace allowlist). DEV_TOOLS builds
// bypass the curation so every installed widget is browseable for testing.
export function catalogEntriesFor(
  surface: PanelSurface,
  opts: { remote?: boolean; deviceTouch?: boolean; forcedGrid?: ForcedGrid; displayBound?: boolean; genericDisplay?: boolean; transposedTile?: boolean } = {},
): CatalogEntry[] {
  return getCatalogEntries().filter(([, def]) => {
    if (!appAvailableForSurface(def.meta, surface, opts)) return false;
    return DEV_TOOLS || def.meta.listed !== false;
  });
}

function SortableCatalogCell({ id, children }: { id: string; children: (drag: CatalogCellDrag) => ReactNode }) {
  const { setNodeRef, transform, transition, listeners, isDragging } = useSortable({ id });
  return <>{children({
    ref: setNodeRef,
    transform: CSS.Transform.toString(transform) ?? undefined,
    transition,
    listeners: listeners as Record<string, unknown> | undefined,
    dragging: isDragging,
  })}</>;
}

// How long the checkmark holds before the overlay switches to "click to edit".
const ADDED_BEAT_MS = 900;

export interface PanelWidgetCatalogProps {
  surface: PanelSurface;
  // Returns the id of the widget that landed, when the host can report one -
  // the desktop catalog uses it to offer "click to edit" right after the add.
  onAdd: (type: string, size: PanelWidgetSize) => string | void;
  // Opens the just-added widget's settings. Desktop catalog only; without it
  // the post-add overlay is not shown.
  onEditWidget?: (widgetId: string) => void;
  // Whether the target grid still has a free slot for a widget of a given
  // size. Cards that would not fit are dimmed and unclickable, with a notice
  // naming the reason. Omitted on surfaces that can spill onto a new page:
  // they are never full, so nothing is dimmed.
  canAddSize?: (size: PanelWidgetSize) => boolean;
  // Widget types already on this panel. A type whose meta sets singleInstance
  // is dimmed once one is placed; every other type ignores this.
  placedTypes?: readonly string[];
  searchable?: boolean;
  variant?: 'panel-sheet' | 'desktop-modal';
  // The target panel connects over the network (paired phone/browser/app), so
  // local-only widgets are hidden.
  remote?: boolean;
  themeMode?: 'dark' | 'light';
  // Inline panel-theme CSS vars (--panel-accent + the --accent family from
  // buildPanelThemeVars). Inside desktop chrome (e.g. the device-management
  // modal) the surrounding stylesheet sets --accent to the desktop's accent;
  // without this prop the search input + previews highlight in the wrong hue.
  themeStyle?: CSSProperties;
  // Skin attributes for a catalog outside a panel skin scope (the desktop device page); they scope the previews only.
  skinAttrs?: PanelSkinAttributes;
  className?: string;
  // Highlight the card matching this widget type. Used by single-widget
  // surfaces (q-series) to mark the device's active widget.
  selectedWidgetType?: string;
  // Single-widget playlist: the library is the playlist. Cards sit in `order`,
  // `enabled` ones are highlighted, a click toggles one and a drag reorders.
  // Replaces onAdd and selectedWidgetType while set.
  playlist?: {
    order: readonly string[];
    enabled: readonly string[];
    onChange: (next: { order: string[]; types: string[] }) => void;
  };
  // Per-device touch capability (promoted monitors): touch-requiring widgets
  // are listed only when the device's display actually has a digitizer.
  deviceTouch?: boolean;
  displayBound?: boolean;
  genericDisplay?: boolean;
  // Forced short-axis slot count of the target grid, which narrows the offered sizes.
  forcedGrid?: ForcedGrid;
  // The single-widget tile has its axes swapped (a quarter-turn render).
  transposedTile?: boolean;
  // Target glass width / height. A single-widget surface's tile takes this
  // shape instead of the grid's square cells.
  glassAspect?: number;
  // Recycles the catalog as a list of one set of widgets (the ones the user
  // made) instead of the add picker: only `types` show, in that order, at the
  // 2x2 size, led by a create tile, with `selection` under the
  // search row for the tile picked via selectedWidgetType. Tiles keep the order
  // given. A tile that fails to render, or whose widget the registry does not
  // list, stays blank under its name rather than showing the crash report or
  // vanishing; `badge` is a short note under a tile's name.
  collection?: {
    items: readonly { type: string; name: string; badge?: string }[];
    emptyLabel: string;
    /** A dashed tile ahead of the list that starts a new one. */
    onCreate: () => void;
    createLabel: string;
    selection?: ReactNode;
    onRename?: (type: string) => void;
    renameAriaLabel?: string;
    onDelete?: (type: string) => void;
    deleteAriaLabel?: string;
  };
}

/** The collection's leading tile; not a widget type, so it can never match one. */
const CREATE_TILE = 'create:new';

export function PanelWidgetCatalog({
  surface,
  onAdd,
  onEditWidget,
  canAddSize,
  placedTypes,
  searchable = true,
  variant = 'panel-sheet',
  remote = false,
  themeMode,
  themeStyle,
  skinAttrs: skinAttrsProp,
  className,
  selectedWidgetType,
  playlist,
  deviceTouch,
  displayBound,
  genericDisplay,
  forcedGrid,
  transposedTile = false,
  glassAspect,
  collection,
}: PanelWidgetCatalogProps) {
  const scopeSkinAttrs = usePanelSkinAttrs();
  const skinAttrs = skinAttrsProp ? undefined : scopeSkinAttrs;
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  // Post-add confirmation on the card that was just clicked (desktop catalog
  // only): a checkmark beat, then a "click to edit" beat that opens the placed
  // widget. It holds until the pointer leaves the card - leaving and coming
  // back is what re-arms adding a second instance of the same widget.
  const [added, setAdded] = useState<{ type: string; widgetId: string; stage: 'added' | 'edit' } | null>(null);
  useEffect(() => {
    if (!added || added.stage !== 'added') return;
    const id = setTimeout(() => setAdded(prev => (prev && prev.stage === 'added' ? { ...prev, stage: 'edit' } : prev)), ADDED_BEAT_MS);
    return () => clearTimeout(id);
  }, [added]);
  const recentWidgets = useRecentWidgets();
  const [preferredSize, setPreferredSize] = usePersistentState<CatalogPreferredSize>(CATALOG_SIZE_KEY, '2x2');
  const changePreferredSize = (key: string) => setPreferredSize(key === '4x2' ? '4x2' : '2x2');
  const sizePrefOptions = SIZE_PREF_KEYS.map(size => ({
    key: size,
    label: SIZE_PREF_ICONS[size],
    ariaLabel: size,
    tooltip: t('panel.add.preferSize', { size }),
  }));
  // Force re-render on marketplace registry refresh - the catalog reads a
  // module-level cache React can't observe without an explicit subscription.
  const forceRender = useReducer((r: number) => r + 1, 0)[1];
  const normalised = query.trim().toLowerCase();

  useEffect(() => {
    if (isMarketplaceRegistryStale()) {
      void loadMarketplaceApps();
    }
    return subscribeMarketplaceRegistry(forceRender);
  }, [forceRender]);

  // Already-placed instances always render via lookupApp; listed apps
  // co-mingle in one grid - no separate section.
  const catalogEntries = catalogEntriesFor(surface, { remote, deviceTouch, forcedGrid, displayBound, genericDisplay, transposedTile });
  const collectionDefs = new Map(getCatalogEntries());
  const collectionItems = collection?.items ?? null;
  const itemByType = new Map((collectionItems ?? []).map(item => [item.type, item]));
  const playlistOrder = playlist
    ? playlistDisplayOrder(playlist.order, catalogEntries.map(([type]) => type))
    : null;
  const entryByType = new Map(catalogEntries);
  const entries: CatalogEntry[] = collectionItems
    ? []
    : playlistOrder
      ? playlistOrder.map(type => [type, entryByType.get(type)!] as CatalogEntry)
      : catalogEntries;
  const matchesSearch = (type: string, def: { meta: { i18nKey: string } }) => {
    if (!normalised) return true;
    const label = (t(def.meta.i18nKey) || type).toLowerCase();
    return label.includes(normalised) || type.toLowerCase().includes(normalised);
  };
  const visible = entries.filter(([type, def]) => matchesSearch(type, def));
  // The list as it stood before this visit's first add, so tiles do not shift under the pointer; a new visit reads the current one.
  const [frozenRecents, setFrozenRecents] = useState<readonly string[] | null>(null);
  const shownRecents = frozenRecents ?? recentWidgets.recents;
  const recentEntries: CatalogEntry[] = collection || playlist
    ? []
    : shownRecents.flatMap(type => {
        const def = entryByType.get(type);
        return def && matchesSearch(type, def) ? [[type, def] as CatalogEntry] : [];
      });
  const visibleItems = (collectionItems ?? []).filter(item =>
    !normalised || item.name.toLowerCase().includes(normalised) || item.type.toLowerCase().includes(normalised));
  const visibleCount = collectionItems ? visibleItems.length : visible.length;


  // No search field on a keyboard-less surface (Y70 kiosk, Q-series): it
  // can't be typed into on-device. A desktop modal editing such a panel
  // keeps it: the operator types on their own keyboard, not the target
  // surface's. The size chips are tap-driven so they stay; single-widget
  // surfaces are locked to one size and get no chips.
  const showSearch = searchable && (variant === 'desktop-modal' || surfaceSupportsTextInput(surface));
  const showSizeChips = !collection && singleWidgetSurfaceSize(surface) === undefined;

  // Measure the available width, then pick a multiple-of-4 column count sized so
  // each cell sits near the target. Cell size drives the panel grid vars below.
  const measureRef = useRef<HTMLDivElement | null>(null);
  const [gridWidth, setGridWidth] = useState(0);
  // Layout effect so the first paint already has the measured column count -
  // avoids a one-frame flash from the fallback 4 columns to the real count.
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const update = () => setGridWidth(el.clientWidth);
    update();
    // jsdom (vitest) has no ResizeObserver; fall back to the one-shot measure.
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const gap = CATALOG_GRID_GAP;
  const cols = gridWidth > 0
    ? Math.max(4, Math.ceil(gridWidth / (CATALOG_TARGET_CELL + gap) / 4) * 4)
    : 4;
  const cellSize = gridWidth > 0 ? (gridWidth - (cols - 1) * gap) / cols : CATALOG_TARGET_CELL;

  // Panel grid CSS vars on the catalog root so the reused .grid +
  // PanelCatalogCell render through the panel's own path for content scale and
  // label-strip sizing. Columns, cell size, and gap are the catalog's own, so
  // browse tiles size for reading rather than matching the target surface.
  // Always set (cols/cellSize fall back before the first measure) so
  // `--panel-columns` is never undefined, which would collapse the grid.
  const rowSize = catalogRowSizeForGlass(surface, glassAspect, cellSize, gap, transposedTile) ?? cellSize;
  const nonSquareTile = Math.abs(rowSize - cellSize) > 0.5;
  const panelGridVars: CSSProperties = {
    '--panel-columns': cols,
    '--panel-cell-size': `${cellSize}px`,
    '--panel-row-size': `${rowSize}px`,
    '--panel-content-scale': `${Math.min(cellSize, rowSize)}px`,
    // Plain-number scale (cell / 90px design base). The default token derives
    // this via CSS trig (`tan(atan2(...))`), which `scale()` reads but the cell
    // scaler's `width: calc(inner / scale)` division does NOT evaluate -
    // leaving widget content scaled down without compensation. A number fills.
    '--panel-scale': Math.min(cellSize, rowSize) / PHONE_WIDGET_REFERENCE_CELL,
    '--panel-gap': `${gap}px`,
  } as CSSProperties;

  // Pack an ordered entry list into `cols` columns the way the panel does:
  // row-major first-free-rect on a single page (no implicit new pages). 1x1
  // widgets are held back and laid out left-to-right on fresh rows BELOW
  // everything else, so the smallest tiles always group at the bottom of the
  // grid instead of back-filling gaps higher up.
  // Picker size for a widget: the user's preferred browse size when the
  // widget supports it on this surface and no offered pickerSize overrides it, else the widget's own picker size
  // (sole-size widgets and single-widget surfaces keep their shape).
  const pickSize = (meta: CatalogEntry[1]['meta']): PanelWidgetSize => {
    const sizes = sizesForSurface(meta, surface, deviceTouch, forcedGrid, transposedTile);
    if (!(meta.pickerSize && sizes.includes(meta.pickerSize)) && sizes.includes(preferredSize)) {
      return preferredSize;
    }
    return pickerSizeFor(meta, surface, deviceTouch, forcedGrid, transposedTile);
  };

  const packEntries = (items: CatalogEntry[]): PanelWidget[] => {
    const sized = items.map(([type, def]) => ({ type, size: pickSize(def.meta) }));
    let acc: PanelLayout = {
      layoutSchemaVersion: 1,
      surface,
      pages: [{ id: 'catalog', widgets: [] }],
    };
    for (const { type, size } of sized.filter(w => w.size !== '1x1')) {
      acc = appendWidget(acc, { id: type, type, size, col: 0, row: 0 }, { gridCols: cols, pageRows: 10_000 }, { singlePage: true });
    }
    const placed = acc.pages[0]?.widgets ?? [];
    const baseRow = placed.reduce((max, w) => Math.max(max, w.row + sizeToSpan(w.size).rows), 0);
    const ones = sized
      .filter(w => w.size === '1x1')
      .map((w, i): PanelWidget => ({
        id: w.type, type: w.type, size: w.size,
        col: i % cols, row: baseRow + Math.floor(i / cols),
      }));
    return [...placed, ...ones];
  };

  const defByType = collectionItems ? collectionDefs : new Map(entries);
  // Each probe is a full placement scan, and only a handful of distinct sizes
  // ever reach it; cache per render so a search keystroke does not rescan.
  const fitCache = new Map<PanelWidgetSize, boolean>();
  const fits = (size: PanelWidgetSize) => {
    if (!canAddSize) return true;
    const cached = fitCache.get(size);
    if (cached !== undefined) return cached;
    const value = canAddSize(size);
    fitCache.set(size, value);
    return value;
  };
  const commitPlaylist = (order: string[], enabled: ReadonlySet<string>) =>
    playlist?.onChange({ order, types: order.filter(type => enabled.has(type)) });
  const togglePlaylistType = (type: string) => {
    if (!playlist || !playlistOrder) return;
    const enabled = new Set(playlist.enabled);
    if (enabled.has(type)) enabled.delete(type);
    else enabled.add(type);
    commitPlaylist(playlistOrder, enabled);
  };
  // The dragged card sits under the pointer at release, so the drag's own
  // pointerup fires a click on it: consumed there, and cleared by the next
  // pointerdown in case the release landed elsewhere.
  const suppressClickRef = useRef(false);
  const onPlaylistDragEnd = (event: DragEndEvent) => {
    const over = event.over ? String(event.over.id) : null;
    const active = String(event.active.id);
    if (!playlist || !playlistOrder || !over || over === active) return;
    const moved = arrayMove(playlistOrder, playlistOrder.indexOf(active), playlistOrder.indexOf(over));
    commitPlaylist(moved, new Set(playlist.enabled));
  };
  const sortSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  // A side-loaded app is marked so it is never mistaken for a Marketplace one. The name is the app's own text.
  const catalogLabel = (type: string, def: { meta: { i18nKey: string } } | undefined): string => {
    const name = def ? t(def.meta.i18nKey) || type : type;
    const id = marketplaceIdFromType(type);
    return id && isSideLoadedListing(getMarketplaceListing(id)) ? t('marketplace.sideLoaded', { name }) : name;
  };

  // A collection keeps its order: 2x2 where the widget has it (else its own size), flowed rather than packed.
  const placeCollection = (): PanelWidget[] => flowTiles(
    [{ type: CREATE_TILE, size: '2x2' as PanelWidgetSize }, ...visibleItems.map(({ type }) => {
      const def = collectionDefs.get(type);
      const size: PanelWidgetSize = def
        ? (sizesForSurface(def.meta, surface, deviceTouch, forcedGrid, transposedTile).includes('2x2')
          ? '2x2'
          : pickerSizeFor(def.meta, surface, deviceTouch, forcedGrid, transposedTile))
        : '2x2';
      return { type, size };
    })],
    cols,
  );

  const renderPacked = (items: CatalogEntry[]) => renderCells(collectionItems ? placeCollection() : packEntries(items));

  // An older Wingman widget with no sample data draws a blank tile: say so.
  const lacksSample = (type: string) => {
    const id = marketplaceIdFromType(type);
    const listing = id ? getMarketplaceListing(id) : undefined;
    return isWingmanListing(listing) && listing?.samplePreview === false;
  };

  const renderCells = (placed: PanelWidget[]) =>
    placed.map(w => {
      if (w.type === CREATE_TILE) {
        return (
          <button
            key={w.id}
            type="button"
            className={styles.createTile}
            style={{ gridColumn: `${w.col + 1} / span 2`, gridRow: `${w.row + 1} / span 2` }}
            onClick={collection?.onCreate}
          >
            <Plus size={20} aria-hidden />
            <span>{collection?.createLabel}</span>
          </button>
        );
      }
      const def = defByType.get(w.type);
      const item = itemByType.get(w.type);
      const alreadyPlaced = !!def?.meta.singleInstance && !!placedTypes?.includes(w.type);
      const addable = fits(w.size) && !alreadyPlaced;
      const cell = (drag?: CatalogCellDrag) => (
        <PanelCatalogCell
          key={w.id}
          widget={w}
          previewStyle={previewFont}
          previewScope={previewScope}
          surface={surface}
          deviceTouch={deviceTouch}
          label={def || !item ? catalogLabel(w.type, def) : item.name}
          notes={[item?.badge, lacksSample(w.type) ? t('panel.add.noPreview') : undefined].filter((n): n is string => !!n)}
          quietFailure={!!collection}
          selected={playlist ? playlist.enabled.includes(w.type) : selectedWidgetType === w.type}
          // Playlist toggles are not placements, so grid room and single-instance limits do not apply.
          disabled={!playlist && !addable}
          disabledHint={!playlist && !addable && !alreadyPlaced && !gridFull ? t('panel.add.someTooLarge') : undefined}
          drag={drag}
          onClick={() => {
            if (playlist) {
              if (suppressClickRef.current) suppressClickRef.current = false;
              else togglePlaylistType(w.type);
              return;
            }
            const widgetId = onAdd(w.type, w.size);
            if (!collection) {
              setFrozenRecents(cur => cur ?? recentWidgets.recents);
              recentWidgets.record(w.type);
            }
            if (variant === 'desktop-modal' && onEditWidget && typeof widgetId === 'string') {
              setAdded({ type: w.type, widgetId, stage: 'added' });
            }
          }}
          addedStage={added?.type === w.type ? added.stage : null}
          onEditAdded={added?.type === w.type ? () => onEditWidget?.(added.widgetId) : undefined}
          onPointerLeave={added?.type === w.type ? () => setAdded(null) : undefined}
          onRename={collection?.onRename ? () => collection.onRename!(w.type) : undefined}
          renameAriaLabel={collection?.renameAriaLabel}
          onDelete={collection?.onDelete ? () => collection.onDelete!(w.type) : undefined}
          deleteAriaLabel={collection?.deleteAriaLabel}
        />
      );
      return playlist
        ? <SortableCatalogCell key={w.id} id={w.type}>{cell}</SortableCatalogCell>
        : cell();
    });

  // Fullness is a property of the grid, not of what is on screen: search and
  // the size chips both narrow `visible` to sets that can all miss while the
  // grid still has a hole. Probe the smallest size instead - nothing fitting
  // 1x1 is the only state the user cannot resolve from inside the catalog.
  const gridFull = canAddSize ? !fits('1x1') : false;

  // The widget browser always renders cards opaque; the device's widget-opacity
  // setting applies only on-device and in the device preview, not while browsing.
  // In the desktop app the catalog chrome (search, chips, captions) keeps the app font; only the previews take the panel's.
  const { chrome: chromeThemeStyle, font: previewFont } = variant === 'desktop-modal'
    ? splitPanelFontStyle(themeStyle)
    : { chrome: themeStyle, font: undefined };
  const catalogStyle = {
    ...chromeThemeStyle,
    ...panelGridVars,
    '--panel-card-bg-opacity': '100%',
  } as CSSProperties;

  const previewScope = skinAttrsProp
    ? { attrs: { ...skinAttrsProp, ...(themeMode ? { 'data-theme': themeMode } : {}), ...(surface ? { 'data-surface': surface } : {}) }, style: { ...themeStyle, ...catalogStyle } as CSSProperties }
    : undefined;

  const rootClass = [
    'panel-root',
    styles.root,
    variant === 'desktop-modal' ? styles.desktop : '',
    nonSquareTile ? panelStyles.glassTile : '',
    className ?? '',
  ].filter(Boolean).join(' ');

  return (
    <div
      className={rootClass}
      {...skinAttrs}
      data-theme={themeMode}
      data-surface={surface}
      style={catalogStyle}
    >
      {(showSearch || showSizeChips) && (
        <div className={styles.search}>
          {showSearch && (
            <SearchInput
              className={styles.searchInput}
              value={query}
              onChange={setQuery}
              placeholder={t('panel.add.searchPlaceholder')}
              // Autofocus only where a keyboard is present and focus is wanted:
              // the desktop modal and the desktop dashboard's add-widget sheet.
              // The phone renders the field but stays unfocused so the on-screen
              // keyboard doesn't pop up.
              autoFocus={!collection && (variant === 'desktop-modal' || surface === 'desktop' || hostedDisplayKeyboard(surface))}
            />
          )}
          {showSizeChips && (
            <ChipGroup
              className={styles.sizeChips}
              ariaLabel={t('panel.add.sizePreference')}
              options={sizePrefOptions}
              activeKey={preferredSize}
              onChange={changePreferredSize}
            />
          )}
        </div>
      )}
      {/* Mounted empty and filled on change: a live region inserted with its
          text already in place is not reliably announced. A card that only
          needs a smaller size says so on hover instead. */}
      <div className={styles.noticeRegion} role="status">
        {gridFull && (
          <div className={styles.notice}>
            <Notice tone="info">{t('panel.add.full')}</Notice>
          </div>
        )}
      </div>
      {collection?.selection}
      <div className={styles.scroller}>
        <div ref={measureRef} className={styles.propWrap}>
          {playlist ? (
            <DndContext
              sensors={sortSensors}
              collisionDetection={closestCenter}
              modifiers={[restrictToParentElement]}
              onDragStart={() => { suppressClickRef.current = true; }}
              onDragEnd={onPlaylistDragEnd}
              onDragCancel={() => { suppressClickRef.current = false; }}
            >
              <SortableContext items={visible.map(([type]) => type)} strategy={rectSortingStrategy}>
                <div
                  className={panelStyles.grid}
                  onPointerDownCapture={() => { suppressClickRef.current = false; }}
                >
                  {renderPacked(visible)}
                </div>
              </SortableContext>
            </DndContext>
          ) : (
            <>
              {recentEntries.length > 0 && (
                <section className={styles.recents} aria-label={t('panel.add.recent')}>
                  <h3 className={styles.sectionTitle}>{t('panel.add.recent')}</h3>
                  <div className={panelStyles.grid}>{renderPacked(recentEntries)}</div>
                </section>
              )}
              <div className={panelStyles.grid}>{renderPacked(visible)}</div>
            </>
          )}
          {visibleCount === 0 && <div className={styles.empty}>{collection && !normalised ? collection.emptyLabel : t('panel.add.noMatches')}</div>}
        </div>
      </div>
    </div>
  );
}
