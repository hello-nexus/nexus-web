import { panelHostAvailable } from './device/panelHostBridge';
import type { DeckIcon } from './widgets/deck/types';

// Canonical shape for the panel widget engine. Mirrors
// nexus-service/Models/Panel/PanelLayoutDto.cs. Keep in sync.

// '2x2round' occupies a 2x2 cell block but is masked to a circle. It exists for
// round glass (the Kraken LCD) and is reserved to those surfaces.
export const PANEL_WIDGET_SIZES = ['1x1', '2x2', '2x4', '4x1', '4x2', '4x4', '2x2round'] as const;
export type PanelBaseWidgetSize = typeof PANEL_WIDGET_SIZES[number];
// A freeform widget span stored as '<cols>x<rows>' beyond the fixed enum. Only widgets whose meta opts in (`freeform`, from a built-in's meta or an SDK app's manifest) may carry one.
export type FreeformWidgetSize = `${number}x${number}`;
export type PanelWidgetSize = PanelBaseWidgetSize | FreeformWidgetSize;
// 'monitor' = a user-promoted OS monitor hosting a fullscreen kiosk
// (service-stamped surface; see PanelSurfaces.Monitor in nexus-service).
// 'lcd-round' / 'lcd-square' / 'lcd-wide' = a cooler LCD fed pushed frames. These are not
// one model's resolution: the panel record carries the real pixel size, so a Galahad II
// LCD, a Kraken and an ID-Cooling FX-LCD share 'lcd-round'.
// The three differ only in the shape of the one tile they carry, which the surface picks.
export const PANEL_SURFACES = [
  'y70', 'q60', 'phone', 'desktop', 'monitor',
  'lcd-round', 'lcd-square', 'lcd-wide',
] as const;
export type PanelSurface = typeof PANEL_SURFACES[number];

// What the service still persists on every Kraken record (and in profile files), so older
// builds find it. Records read as 'lcd-round' through canonicalPanelRecord (src/api/panel.ts);
// the web never stamps it.
export const LEGACY_KRAKEN_SURFACE = 'kraken';
export const NZXT_KRAKEN_FAMILY = 'nzxt-kraken';
// The Kraken's grid density, stamped on its record because 'lcd-round' estimates another.
export const KRAKEN_PANEL_DPI = 240;

// Whether a surface accepts direct pointer input. Q60 is display-only;
// desktop, phone, Y70 support interactive widget controls (desktop via mouse).
// 'monitor' is per-DEVICE: a promoted monitor is interactive only when an
// integrated touch digitizer targets it (capabilities.touch on its record);
// plain monitors are glanceable displays like the Q-series.
export function surfaceSupportsTouch(surface: PanelSurface, deviceTouch?: boolean): boolean {
  if (surface === 'q60') return false;
  // A monitor or a USB glass has touch only when its device reports a digitizer.
  if (surface === 'monitor' || surface === 'lcd-round' || surface === 'lcd-square' || surface === 'lcd-wide') return deviceTouch === true;
  return true;
}

// Whether a panel's page runs on another device rather than on this PC: a LAN or
// relay browser, or a Q-series cooler, whose own WebView reaches the service over
// adb with a panel-only token. Gates local-only widgets only; phone and desktop
// reach are left to the remote flag and the surfaces list.
export function panelServedOffHost(glassSurface: PanelSurface, pageOnRemoteHost: boolean, simulator = false): boolean {
  if (glassSurface === 'q60') return true;
  return pageOnRemoteHost && !simulator && glassSurface !== 'desktop' && glassSurface !== 'phone';
}

export type SurfaceInputMode = 'touch' | 'pointer' | 'none';

// The operator's input method at this surface, for SDK widgets branching on
// touch vs mouse vs no input at all. Desktop is mouse ('pointer'), Y70/phone
// are direct touch, the Q-series is display-only ('none'), and a monitor or USB
// glass follows its device's digitizer as in surfaceSupportsTouch.
export function surfaceInputMode(surface: PanelSurface, deviceTouch?: boolean): SurfaceInputMode {
  if (surface === 'desktop') return 'pointer';
  return surfaceSupportsTouch(surface, deviceTouch) ? 'touch' : 'none';
}

// The tile shape an SDK widget is actually rendered into. Only '2x2round'
// (round glass: the Kraken LCD) masks to a circle; every other size is rect.
export function widgetDisplayShape(size: PanelWidgetSize): 'rect' | 'round' {
  return size === '2x2round' ? 'round' : 'rect';
}

// Whether this surface is rendered off-screen by the streamed-panels engine
// and pushed to the device as encoded video (the Kraken LCD, the round/square/
// wide cooler glass, the Q-series ArtInChip pipeline) rather than shown in a
// real, user-facing browser window on this PC. An SDK widget's audio must stay
// silent on these surfaces - the render runs on the host machine's speakers,
// not the device the operator is looking at.
//
// 'monitor' is ambiguous by surface id alone: a promoted OS display and the
// ArtInChip D213's streamed capture both use it (D213PanelDiscovery.cs in
// nexus-service). `displayBound` (PanelDeviceRecord.displayId set) tells them
// apart - PanelDisplayBoundContext supplies the real per-device value.
export function isStreamedPanelSurface(surface: PanelSurface, displayBound = true): boolean {
  if (surface === 'lcd-round' || surface === 'lcd-square'
    || surface === 'lcd-wide' || surface === 'q60') return true;
  return surface === 'monitor' && !displayBound;
}

// What the panel knows about its glass beyond the surface id; PanelApp supplies both through context.
export interface PanelInputFacts {
  displayBound?: boolean;
  // The record's digitizer flag; null or undefined means unknown.
  deviceTouch?: boolean | null;
}

export type PanelKeyboard = 'physical' | 'on-screen' | 'none';

// The keyboard the operator at a panel's glass types on. Pass the GLASS
// surface: a grid size lays streamed glass (LMK100, E87, Q-series Small) out as
// 'monitor', and a streamed page also runs under a WebView2 host. A promoted
// monitor counts only when its digitizer check came back negative: the host then
// hands it the PC keyboard (nexus.panel.activatable). Touch screens, unknown
// touch and streamed glass have none.
export function panelKeyboard(surface: PanelSurface, input: PanelInputFacts = {}): PanelKeyboard {
  if (surface === 'desktop') return 'physical';
  if (surface === 'phone') return 'on-screen';
  if (surface === 'monitor' && input.displayBound === true && input.deviceTouch === false && panelHostAvailable()) return 'physical';
  return 'none';
}

// Whether free-text fields may render in a settings sheet: the glass has a
// keyboard, or the sheet is edited from a desktop editor or the native app
// shell, where the operator types on the PC's own keyboard.
export function canEditFreeText(surface?: PanelSurface, desktopEditor?: boolean, input?: PanelInputFacts): boolean {
  if (desktopEditor) return true;
  // Read directly: importing windowActions here would be circular.
  const w = typeof window !== 'undefined' ? (window as Window & { nexusShellPlatform?: string }) : null;
  const shell = w?.nexusShellPlatform;
  if (shell === 'windows-app' || shell === 'mac-app') return true;
  if (surface === undefined) return true;
  return panelKeyboard(surface, input) !== 'none';
}

// Surfaces hosting one widget at a fixed size. Add a surface by adding an
// entry here; nothing else should branch on a literal surface name. Q-series
// LCD: ~240x800 portrait strip, no touch, room for one tile.
export const SINGLE_WIDGET_SURFACE_SIZE: Readonly<Partial<Record<PanelSurface, PanelWidgetSize>>> = {
  q60: '2x4',
  // Cooler LCDs: one tile, masked to the glass's shape.
  'lcd-round': '2x2round',
  'lcd-square': '2x2',
  // Wide cooler glass (a 1600x720 Thermalright Wonder Vision): a landscape tile.
  // Like the rest of the family it holds one widget per page, with no placing.
  'lcd-wide': '4x2',
};

/** The shape of a surface's display: a round display carries one circular tile, every other surface is rectangular. */
export function surfaceDisplayShape(surface: PanelSurface): 'rect' | 'round' {
  const size = singleWidgetSurfaceSize(surface);
  return size ? widgetDisplayShape(size) : 'rect';
}

/** A '<cols>x<rows>' size with its axes swapped; a square or named (round) size is returned as is. */
export function transposeWidgetSize(size: PanelWidgetSize): PanelWidgetSize {
  const span = parseWidgetSizeSpan(size);
  return span && span.cols !== span.rows ? `${span.rows}x${span.cols}` as PanelWidgetSize : size;
}

/**
 * The one tile a single-widget surface hosts. `transposed` swaps its axes for a
 * panel rendering rotated a quarter turn; see tileTransposed for when that holds.
 */
export function singleWidgetSurfaceSize(surface: PanelSurface, transposed = false): PanelWidgetSize | undefined {
  const size = SINGLE_WIDGET_SURFACE_SIZE[surface];
  return size && transposed ? transposeWidgetSize(size) : size;
}

// The size a widget should lay out and theme for. The round tile is a 2x2 cell
// block masked to a circle, so widgets treat it as 2x2 and the card fits that
// square inside the circle; without this every `size === '2x2'` branch falls
// through to the largest layout, which then overflows the glass.
export function widgetLayoutSize(size: PanelWidgetSize): PanelWidgetSize {
  return size === '2x2round' ? '2x2' : size;
}

// Cooler glass fed pushed frames: the service can turn the bytes for a pump head
// mounted upside down. The Kraken is excluded - its transport has no such filter.
const MOUNT_ORIENTABLE_SURFACES: ReadonlySet<PanelSurface> =
  new Set<PanelSurface>(['lcd-round', 'lcd-square', 'lcd-wide']);

export function surfaceSupportsMountOrientation(surface: PanelSurface, family?: string | null): boolean {
  return MOUNT_ORIENTABLE_SURFACES.has(surface) && family !== NZXT_KRAKEN_FAMILY;
}

// Square cooler glass can be landscape, where its tile is shorter than the
// width-derived cell, so content scales to the shorter cell side.
const SHORT_SIDE_CONTENT_SURFACES: ReadonlySet<PanelSurface> = new Set<PanelSurface>(['lcd-square']);

export function surfaceScalesContentToShortSide(surface: PanelSurface): boolean {
  return SHORT_SIDE_CONTENT_SURFACES.has(surface);
}

export function isSingleWidgetSurface(surface: PanelSurface): boolean {
  return singleWidgetSurfaceSize(surface) !== undefined;
}

// Pages are reached by swiping, so a panel without touch keeps one page, except a
// display-bound multi-widget panel, which has a clickable pager.
export function surfaceAllowsPages(surface: PanelSurface, deviceTouch?: boolean, displayBound = false, genericDisplay = false): boolean {
  if (genericSinglePage(genericDisplay, surface, deviceTouch)) return false;
  return surfaceSupportsTouch(surface, deviceTouch) || (displayBound && !isSingleWidgetSurface(surface));
}

export function surfaceAllowsDock(surface: PanelSurface, deviceTouch?: boolean, displayBound = false, genericDisplay = false): boolean {
  return surface !== 'desktop' && !isSingleWidgetSurface(surface) && surfaceAllowsPages(surface, deviceTouch, displayBound, genericDisplay);
}

// A mouse-only generic display keeps one page and no tap-to-immersive; a touch one swipes and taps like any touch panel.
export function genericSinglePage(genericDisplay: boolean, surface: PanelSurface, deviceTouch?: boolean): boolean {
  return genericDisplay && !surfaceSupportsTouch(surface, deviceTouch);
}

// An OS display promoted to a panel that no curated device claims (a curated one carries capabilities.family).
export function isGenericDisplayPanel(glassSurface: PanelSurface, family: string | undefined, displayBound: boolean): boolean {
  return glassSurface === 'monitor' && displayBound && !family;
}

// A panel offering the Widget size switch lays out each size as another surface does, while its own surface keeps driving the hardware.
export const PANEL_WIDGET_SIZE_MODES = ['large', 'midlarge', 'small', 'medium', 'xsmall', 'compact'] as const;
export type PanelWidgetSizeMode = typeof PANEL_WIDGET_SIZE_MODES[number];

export const ICUE_LINK_LCD5_FAMILY = 'icue-link-lcd5';
export const HYDROSHIFT2_CURVE_FAMILY = 'lianli-hydroshift2-curve';
export const LIANLI_SCREEN88_FAMILY = 'lianli-screen88';
export const LIANLI_SCREEN92_FAMILY = 'lianli-screen92';
export const HYTE_Y60_FAMILY = 'hyte-y60';
export const HORIZON_FAMILY = 'horizon';
export const MERIDIAN_FAMILY = 'meridian';
// Dashboard preview only: the on-device render is never clipped. Corner radius as a share of the short edge, per family.
export const PANEL_FAMILY_PREVIEW_CORNER_RATIO: Readonly<Record<string, number>> = {
  [HORIZON_FAMILY]: 0.084,
};

// Widget padding a family starts at when no value is stored; a family absent here starts at the stock default.
export const PANEL_FAMILY_DEFAULT_WIDGET_PADDING: Readonly<Record<string, number>> = {
  [HORIZON_FAMILY]: 150,
  [MERIDIAN_FAMILY]: 150,
};

export function panelFamilyDefaultWidgetPadding(family: string | undefined): number | undefined {
  return family ? PANEL_FAMILY_DEFAULT_WIDGET_PADDING[family] : undefined;
}

/** The preview's display corner radius in px for a family at a rendered size, or undefined when the family shows square corners. */
export function panelPreviewCornerRadius(family: string | undefined, width: number, height: number): number | undefined {
  const ratio = family ? PANEL_FAMILY_PREVIEW_CORNER_RATIO[family] : undefined;
  return ratio === undefined ? undefined : Math.round(ratio * Math.min(width, height) * 100) / 100;
}

export const ASUS_GLACIAL_LCD_FAMILY = 'asus-glacial-lcd';
export const ZMATRICES_LCD_FAMILY = 'zmatrices-lcd';
export const ZMATRICES_MAX_E87_FAMILY = 'zmatrices-max-e87';
export const LMK100_FAMILY = 'lmk100';
export const ARC_FAMILY = 'arc';
const E87_EXACT_GRID_FAMILIES: readonly string[] = [ZMATRICES_MAX_E87_FAMILY, LMK100_FAMILY];
const ZMATRICES_FAMILIES: readonly string[] = [ZMATRICES_LCD_FAMILY, ZMATRICES_MAX_E87_FAMILY, LMK100_FAMILY, ARC_FAMILY];

export interface ExactGrid {
  columns: number;
  rows: number;
}

export interface PanelWidgetSizeOptions {
  default: PanelWidgetSizeMode;
  // The sizes a panel offers; a size absent here is not offered.
  layoutSurface: Readonly<Partial<Record<PanelWidgetSizeMode, PanelSurface>>>;
  // Physical px/inch of the glass, for a size laid out as a density-sized grid.
  dpi?: number;
  // Short-axis slot count a size forces, replacing the density-derived one.
  shortSideSlots?: Readonly<Partial<Record<PanelWidgetSizeMode, number>>>;
  // Exact landscape (columns x rows) grid a size forces, bypassing even-count rounding; portrait transposes it.
  exactGrid?: Readonly<Partial<Record<PanelWidgetSizeMode, ExactGrid>>>;
  // Share of the density-derived short-axis slot count a size keeps.
  densitySlotShare?: Readonly<Partial<Record<PanelWidgetSizeMode, number>>>;
  // Fixed slider label per size. A size a record holds is always laid out; its label gives it a slider stop.
  percentLabels?: Readonly<Partial<Record<PanelWidgetSizeMode, number>>>;
}

const ZMATRICES_MAX_E87_GRIDS: Readonly<Partial<Record<PanelWidgetSizeMode, ExactGrid>>> = {
  midlarge: { columns: 6, rows: 2 },
  medium: { columns: 8, rows: 3 },
  small: { columns: 10, rows: 4 },
};

// The Q-series and the iCUE LINK 5" LCD share one portrait glass size: Large is the
// Q-series' one full-screen tile, Small a monitor grid sized by the glass's density.
const ONE_TILE_OR_GRID: Readonly<Partial<Record<PanelWidgetSizeMode, PanelSurface>>> = { large: 'q60', small: 'monitor' };
// Where the default is a single tile the existing density grid is the 50% stop; where it is a grid, 50% doubles its count.
const TILE_AND_GRID_LABELS = { large: 100, small: 50 } as const;
const GRID_AND_DOUBLE_LABELS = { small: 100, compact: 50 } as const;
// Large is a single tile (iCUE LCD5) or a forced two-column grid (Y60), the stop above the default.
const LARGE_ABOVE_GRID_LABELS = { large: 200, ...GRID_AND_DOUBLE_LABELS } as const;

export function panelWidgetSizeOptions(surface: PanelSurface, family?: string | null): PanelWidgetSizeOptions | undefined {
  if (surface === 'q60') return { default: 'large', layoutSurface: ONE_TILE_OR_GRID, percentLabels: TILE_AND_GRID_LABELS };
  if (surface === 'monitor' && family === ICUE_LINK_LCD5_FAMILY) return { default: 'small', layoutSurface: { ...ONE_TILE_OR_GRID, compact: 'monitor' }, densitySlotShare: { compact: 2 }, percentLabels: LARGE_ABOVE_GRID_LABELS };
  // HydroShift II OLED Curved: Large is its one wide tile, Small a landscape grid
  // sized by the glass's physical density at its rendered resolution.
  if (surface === 'lcd-wide' && family === HYDROSHIFT2_CURVE_FAMILY) {
    return { default: 'large', layoutSurface: { large: 'lcd-wide', small: 'monitor' }, dpi: 379, percentLabels: TILE_AND_GRID_LABELS };
  }
  // ASUS Glacial LCD: Large is its one full-glass tile, Small a monitor grid sized by density.
  if (surface === 'lcd-square' && family === ASUS_GLACIAL_LCD_FAMILY) {
    return { default: 'large', layoutSurface: { large: 'lcd-square', small: 'monitor' }, percentLabels: TILE_AND_GRID_LABELS };
  }
  // ZMatrices MAX E87 and iBUYPOWER LMK100: 6x2, 8x3, 10x4 (stored Small) grids and the Large tile; unset E87 is Large, unset LMK100 the 8x3 grid.
  if (surface === 'lcd-wide' && family && E87_EXACT_GRID_FAMILIES.includes(family)) {
    return {
      default: family === LMK100_FAMILY ? 'medium' : 'large',
      layoutSurface: { large: 'lcd-wide', midlarge: 'monitor', medium: 'monitor', small: 'monitor' },
      exactGrid: ZMATRICES_MAX_E87_GRIDS,
      percentLabels: { large: 200, midlarge: 150, medium: 100, small: 75 },
    };
  }
  // Aftershock Glacier Matrix and Arc: Large is one wide tile, Small a density-sized landscape grid.
  if (surface === 'lcd-wide' && family && ZMATRICES_FAMILIES.includes(family)) {
    return { default: 'large', layoutSurface: { large: 'lcd-wide', small: 'monitor' }, percentLabels: TILE_AND_GRID_LABELS };
  }
  // Lian Li Universal Screen 8.8 and 9.2 LCD: Large forces a coarse short axis, so cells are fewer and bigger.
  if (surface === 'monitor' && (family === LIANLI_SCREEN88_FAMILY || family === LIANLI_SCREEN92_FAMILY)) {
    return {
      default: 'small',
      layoutSurface: { large: 'monitor', small: 'monitor', medium: 'monitor', compact: 'monitor' },
      shortSideSlots: { large: 2 },
      densitySlotShare: { medium: 1.5, compact: 2 },
      percentLabels: { large: 200, small: 100, medium: 75, compact: 50 },
    };
  }
  // Horizon: its own three fixed column counts across the short axis (no density grid, its size is unknown). Meridian has the same resolution.
  if (surface === 'monitor' && (family === HORIZON_FAMILY || family === MERIDIAN_FAMILY)) {
    return {
      default: 'small',
      layoutSurface: { midlarge: 'monitor', small: 'monitor', medium: 'monitor' },
      shortSideSlots: { midlarge: 2, small: 4, medium: 6 },
      percentLabels: { midlarge: 150, small: 100, medium: 75 },
    };
  }
  // HYTE Y60 display: a wide bar that usually runs rotated to portrait. The forced count applies to the
  // short axis in either orientation, so Large gives fewer, bigger cells; Small is the density grid.
  if (surface === 'monitor' && family === HYTE_Y60_FAMILY) {
    return { default: 'small', layoutSurface: { large: 'monitor', small: 'monitor', compact: 'monitor' }, shortSideSlots: { large: 2 }, densitySlotShare: { compact: 2 }, percentLabels: LARGE_ABOVE_GRID_LABELS };
  }
  // HYTE Y70: every size stays the y70 surface, so backdrop, theme, touch, frost and hit-test never change.
  // Large is the fixed grid it always had; Medium and Compact force more columns, and the rows follow from square cells.
  if (surface === 'y70') {
    return { default: 'large', layoutSurface: { large: 'y70', medium: 'y70', compact: 'y70' }, shortSideSlots: { medium: Y70_COLUMN_STOPS.medium, compact: Y70_COLUMN_STOPS.compact }, percentLabels: { large: 100, medium: 75, compact: 50 } };
  }
  // A plain OS monitor: 100% is its density grid; stops above it divide the short-axis count, stops below multiply it.
  if (surface === 'monitor' && !family) {
    return {
      default: 'small',
      layoutSurface: { large: 'monitor', midlarge: 'monitor', small: 'monitor', medium: 'monitor', xsmall: 'monitor' },
      densitySlotShare: { large: 0.5, midlarge: 1 / 1.5, medium: 1.5, xsmall: 2 },
      percentLabels: { large: 200, midlarge: 150, small: 100, medium: 75, xsmall: 50 },
    };
  }
  return undefined;
}

export const Y70_COLUMN_STOPS = { medium: 6, compact: 8 } as const;

// A grid whose short axis a Widget size forces; landscape means the short axis is its rows.
export interface ForcedGrid {
  slots: number;
  landscape: boolean;
}

export function forcedGridOf(slots: number | undefined, landscape: boolean, exactGrid?: ExactGrid): ForcedGrid | undefined {
  if (slots !== undefined) return { slots, landscape };
  if (!exactGrid) return undefined;
  const shortSide = Math.min(exactGrid.columns, exactGrid.rows);
  return shortSide < 4 ? { slots: shortSide, landscape } : undefined;
}

export function widgetSizeExactGrid(
  options: PanelWidgetSizeOptions | undefined,
  mode: PanelWidgetSizeMode | undefined,
): ExactGrid | undefined {
  if (!options || !mode) return undefined;
  return options.exactGrid?.[mode];
}

// The short-axis slot count a Widget size forces, if any. `densitySlots` is the
// glass's density-derived count (columnsForPhysicalSize), which a share scales.
export function widgetSizeShortSideSlots(
  options: PanelWidgetSizeOptions | undefined,
  mode: PanelWidgetSizeMode | undefined,
  densitySlots: number | undefined,
): number | undefined {
  if (!options || !mode) return undefined;
  const share = options.densitySlotShare?.[mode];
  if (share === undefined) {
    const forced = options.shortSideSlots?.[mode];
    return forced === undefined ? undefined : evenCount(forced);
  }
  return densitySlots === undefined ? undefined : evenCount(densitySlots * share);
}

/** The nearest even count, ties up, within the grid limits: a column count is never odd, so a 2x2 tile always fits. */
export function evenCount(value: number): number {
  return Math.min(GRID_SLOTS_MAX, Math.max(GRID_SLOTS_MIN, Math.round(value / 2) * 2));
}

// Short-axis cell counts a record's grid density may name; even, so a 2x2 tile always fits.
export const GRID_SLOTS_MIN = 2;
export const GRID_SLOTS_MAX = 64;

/** The record's own grid density when valid, else undefined; zero is the wire's "unset". */
export function normalizeGridSlots(value: number | null | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  const even = Math.round(value / 2) * 2;
  return Math.min(GRID_SLOTS_MAX, Math.max(GRID_SLOTS_MIN, even));
}

// Records written before Widget size had stops only ever resolved to these three sizes, so the migration keeps to them.
const LEGACY_SIZE_SHARE = { large: 0.5, small: 1, xsmall: 2 } as const;

/** The size whose short-axis count is nearest, by ratio, to a record's retired grid density. */
export function sizeForLegacyGridSlots(gridSlots: number | null | undefined, densitySlots: number | undefined): PanelWidgetSizeMode | undefined {
  const slots = normalizeGridSlots(gridSlots);
  if (slots === undefined || !densitySlots) return undefined;
  let best: { mode: PanelWidgetSizeMode; err: number } | undefined;
  for (const mode of ['large', 'small', 'xsmall'] as const) {
    const candidate = Math.min(GRID_SLOTS_MAX, Math.max(GRID_SLOTS_MIN, Math.round(densitySlots * LEGACY_SIZE_SHARE[mode])));
    const err = Math.abs(Math.log(slots / candidate));
    if (!best || err < best.err - 1e-9) best = { mode, err };
  }
  return best?.mode;
}

// The grid whose cell sizes the panel's floating chrome (menus, sheets, tray), so chrome keeps the size
// the default widget size gives it whatever size is chosen. ZMatrices glass is laid out as one tile, a single
// cell the size of the glass, so its chrome reads the physical-density grid instead. Undefined where a
// multi-widget panel offers no size choice.
export interface ChromeGrid {
  surface: PanelSurface;
  shortSideSlots?: number;
  dpi?: number;
}

export function largeChromeGrid(
  surface: PanelSurface,
  family: string | null | undefined,
  recordDpi: number | null | undefined,
  surfaceDpi: Readonly<Record<PanelSurface, number>>,
  densitySlots?: number,
): ChromeGrid | undefined {
  const options = panelWidgetSizeOptions(surface, family);
  const referenceSurface = options ? options.layoutSurface[options.default] ?? surface : surface;
  if (family && ZMATRICES_FAMILIES.includes(family) && isSingleWidgetSurface(referenceSurface)) {
    return { surface: 'monitor', shortSideSlots: undefined, dpi: recordDpi || options?.dpi || surfaceDpi[surface] };
  }
  if (!options) return undefined;
  // The size the panel defaults to (its 100%), so chrome is the size it always was at the default.
  const reference = options.default;
  return {
    surface: options.layoutSurface[reference] ?? surface,
    shortSideSlots: widgetSizeShortSideSlots(options, reference, densitySlots),
    dpi: panelLayoutDpi(surface, family, reference, recordDpi, surfaceDpi),
  };
}

/** The chrome grid on the preview's CSS px density basis: a native-px chrome density is divided by the canvas DPR. */
export function previewChromeGrid(
  chrome: ChromeGrid | undefined,
  layoutSurface: PanelSurface,
  gridDpi: number | undefined,
  canvasDpr: number,
): ChromeGrid | undefined {
  if (!chrome) return undefined;
  if (chrome.dpi) return { ...chrome, dpi: chrome.dpi / canvasDpr };
  return chrome.surface === layoutSurface && gridDpi ? { ...chrome, dpi: gridDpi } : chrome;
}

export function panelShortSideSlots(
  surface: PanelSurface,
  family: string | null | undefined,
  widgetSize: string | null | undefined,
  densitySlots?: number,
): number | undefined {
  return widgetSizeShortSideSlots(
    panelWidgetSizeOptions(surface, family),
    resolvePanelWidgetSize(surface, family, widgetSize),
    densitySlots,
  );
}

export function panelExactGrid(
  surface: PanelSurface,
  family: string | null | undefined,
  widgetSize: string | null | undefined,
): ExactGrid | undefined {
  return widgetSizeExactGrid(
    panelWidgetSizeOptions(surface, family),
    resolvePanelWidgetSize(surface, family, widgetSize),
  );
}

// Density for a panel's grid: the record's own, else the glass's when Widget size
// lays it out as another surface (whose estimate would be wrong for this glass).
export function panelLayoutDpi(
  surface: PanelSurface,
  family: string | null | undefined,
  widgetSize: string | null | undefined,
  recordDpi: number | null | undefined,
  surfaceDpi: Readonly<Record<PanelSurface, number>>,
): number | undefined {
  if (recordDpi) return recordDpi;
  if (panelLayoutSurface(surface, family, widgetSize) === surface) return undefined;
  return panelWidgetSizeOptions(surface, family)?.dpi ?? surfaceDpi[surface];
}

export function resolvePanelWidgetSize(
  surface: PanelSurface,
  family: string | null | undefined,
  widgetSize: string | null | undefined,
): PanelWidgetSizeMode | undefined {
  const options = panelWidgetSizeOptions(surface, family);
  if (!options) return undefined;
  const named = PANEL_WIDGET_SIZE_MODES.find(m => m === widgetSize);
  return named && options.layoutSurface[named] ? named : options.default;
}

// The surface whose layout rules (grid, single tile, sizes, playlist) the panel follows.
export function panelLayoutSurface(
  surface: PanelSurface,
  family: string | null | undefined,
  widgetSize: string | null | undefined,
): PanelSurface {
  const options = panelWidgetSizeOptions(surface, family);
  const mode = resolvePanelWidgetSize(surface, family, widgetSize);
  return (options && mode ? options.layoutSurface[mode] : undefined) ?? surface;
}

// A panel with no stored background starts solid, except a Q-series cooler, whose
// page runs on the cooler's own SoC rather than the PC.
export function surfaceDefaultsToAnimatedBackground(surface: PanelSurface): boolean {
  return surface === 'q60';
}

/** Input the widget registry sees: a display-bound panel always has its mouse. */
export function widgetInputOf(deviceTouch: boolean | undefined, displayBound: boolean): boolean | undefined {
  return displayBound ? true : deviceTouch;
}

/** Input a widget cell sees: a known display keeps its own digitizer answer, only a generic display's mouse counts as input. */
export function cellInputOf(deviceTouch: boolean | undefined, genericDisplay: boolean): boolean | undefined {
  return genericDisplay ? true : deviceTouch;
}

// Whether a press on the canvas can drag, resize or remove widgets. The device-page
// preview is edited with the dashboard's mouse, so any multi-widget panel qualifies
// there; on the glass itself a touch surface does, and so does a display-bound
// multi-widget panel, which its mouse edits.
export function panelCanvasEditable(surface: PanelSurface, deviceTouch: boolean | undefined, preview: boolean, displayBound = false): boolean {
  if (preview) return !isSingleWidgetSurface(surface);
  return surfaceSupportsTouch(surface, deviceTouch) || (displayBound && !isSingleWidgetSurface(surface));
}

// Sizes reserved for single-widget surfaces. Multi-widget surfaces hide them
// from the size picker and snap persisted widgets to the nearest non-reserved
// size on reconcile.
//
// Derived from SINGLE_WIDGET_SURFACE_SIZE, minus the sizes multi-widget surfaces
// also offer. '2x4' and '2x2round' are genuinely reserved - a Q60 strip and round
// glass - but square cooler glass takes a plain '2x2' and wide glass a plain '4x2',
// and reserving either would hide an ordinary size from the picker everywhere and
// snap existing widgets off it.
const SHARED_WITH_MULTI_WIDGET_SURFACES: ReadonlySet<PanelWidgetSize> =
  new Set<PanelWidgetSize>(['2x2', '4x2']);

export const SINGLE_WIDGET_SIZES: ReadonlySet<PanelWidgetSize> = new Set(
  Object.values(SINGLE_WIDGET_SURFACE_SIZE).filter(
    (s): s is PanelWidgetSize => s !== undefined && !SHARED_WITH_MULTI_WIDGET_SURFACES.has(s),
  ),
);

// Largest side a stored freeform span may claim; keeps a corrupt string from
// producing an absurd grid track.
const FREEFORM_MAX_SIDE = 32;

/** The span a '<cols>x<rows>' string names, or null when it is not one. */
export function parseWidgetSizeSpan(size: string | null | undefined): { cols: number; rows: number } | null {
  const match = /^([1-9]\d?)x([1-9]\d?)$/.exec(size ?? '');
  if (!match) return null;
  const cols = Number(match[1]);
  const rows = Number(match[2]);
  return cols <= FREEFORM_MAX_SIDE && rows <= FREEFORM_MAX_SIDE ? { cols, rows } : null;
}

/** A '<cols>x<rows>' span outside the fixed enum. */
export function isFreeformWidgetSize(size: string | null | undefined): size is FreeformWidgetSize {
  return parseWidgetSizeSpan(size) !== null && !PANEL_WIDGET_SIZES.includes(size as PanelBaseWidgetSize);
}

export function normalizePanelWidgetSize(size: string | null | undefined): PanelWidgetSize {
  if (PANEL_WIDGET_SIZES.includes(size as PanelBaseWidgetSize)) return size as PanelWidgetSize;
  return isFreeformWidgetSize(size) ? size : '4x4';
}

export function normalizePanelWidgetSizeForSurface(
  size: string | null | undefined,
  surface: PanelSurface,
  transposedTile = false,
): PanelWidgetSize {
  const normalized = normalizePanelWidgetSize(size);
  const single = singleWidgetSurfaceSize(surface, transposedTile);
  if (single !== undefined) return single;
  return normalized;
}

/**
 * Per-widget config value on the wire (raw JSON). Widgets read scalars or
 * declared structured shapes. Shared by native and marketplace widgets.
 */
export type PanelConfigValue =
  | string
  | number
  | boolean
  | null
  | PanelConfigValue[]
  | { [key: string]: PanelConfigValue };

export interface PanelWidget {
  id: string;
  type: string;
  size: PanelWidgetSize;
  // Top-left cell of the widget's rect on its page grid; canonical placement.
  // Gaps are allowed and NEVER auto-filled. The renderer reads these directly,
  // not a flat order.
  col: number;
  row: number;
  isImmersive?: boolean;
  // A locked widget cannot be dragged, resized or edited until unlocked.
  locked?: boolean;
  config?: Record<string, PanelConfigValue>;
}

export interface PanelPage {
  id: string;
  label?: string;
  icon?: DeckIcon;
  widgets: PanelWidget[];
}

export interface PanelWidgetPlaylist {
  enabled: boolean;
  /** Seconds each widget holds; one of SLIDESHOW_INTERVALS. */
  interval: number;
  shuffle: boolean;
  /** Enabled widget types in play order, each at most once. */
  types: string[];
  /** Every arranged widget type, enabled or not, in the editor's library order. */
  order: string[];
  /** Manual jump from the editor's arrows; `at` (unix ms) re-fires a jump to the same type. */
  cursor?: { type: string; at: number };
}

export interface PanelLayout {
  layoutSchemaVersion: number;
  surface: PanelSurface;
  pages: PanelPage[];
  // The Deck shown on every page, flush with the top (row 0) or bottom edge; its full rows are reserved on every page.
  docked?: PanelWidget;
  activePageId?: string;
  // Single-widget surfaces (Q-series) show one widget at a time; swapping which
  // widget is shown would otherwise discard the outgoing one's config. This
  // remembers each widget type's last config so switching back restores it.
  // Keyed by widget type. Unused (undefined) on multi-widget surfaces, where
  // every widget's config already lives on its own PanelWidget in `pages`.
  singleWidgetConfigs?: Record<string, Record<string, PanelConfigValue>>;
  // Single-widget surfaces: widget types the panel rotates through. Unused on
  // multi-widget surfaces.
  widgetPlaylist?: PanelWidgetPlaylist;
  // Widget the panel opens straight into immersive view on load, skipping the
  // dashboard. At most one, and it must be on the first page - the toggle that
  // sets it is only reachable there, so normalizePanelLayout drops an id that
  // names no first-page widget rather than stranding it.
  immersiveOnLoadWidgetId?: string;
}

/** Only the Deck can be docked. */
export function canDockWidget(widget: PanelWidget): boolean {
  return widget.type === 'deck';
}

export function isWidgetDocked(layout: PanelLayout, widgetId: string): boolean {
  return layout.docked?.id === widgetId;
}

export function allLayoutWidgets(layout: PanelLayout): PanelWidget[] {
  const pageWidgets = layout.pages.flatMap(p => p.widgets);
  return layout.docked ? [...pageWidgets, layout.docked] : pageWidgets;
}
