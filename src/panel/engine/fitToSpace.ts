import { isSingleWidgetSurface, surfaceDisplayShape, type PanelSurface } from '../types';

// Mirrors --panel-round-fit in styles/tokens.scss: the share of a round tile's diameter its content box keeps.
export const ROUND_TILE_FIT = 0.85;

/** Only a surface holding one widget offers Fit to space; a grid has no single tile to grow. */
export function panelFitToSpaceAvailable(surface: PanelSurface): boolean {
  return isSingleWidgetSurface(surface);
}

/** The stored toggle as it applies to a surface: off by default, and never on where it is not offered. */
export function fitToSpaceActive(surface: PanelSurface, stored: boolean | null | undefined): boolean {
  return stored === true && panelFitToSpaceAvailable(surface);
}

/**
 * The share of the display the tile's content box spans. The box is laid out at one fixed size and scaled as a unit,
 * so growing it keeps every internal proportion; only a round tile has an inset to give back.
 */
export function tileFitShare(surface: PanelSurface, active: boolean): number {
  if (surfaceDisplayShape(surface) !== 'round') return 1;
  return active ? 1 : ROUND_TILE_FIT;
}

/** How much larger the whole tile renders with Fit to space on than off. */
export function fitToSpaceGrowth(surface: PanelSurface, active: boolean): number {
  return tileFitShare(surface, active) / tileFitShare(surface, false);
}
