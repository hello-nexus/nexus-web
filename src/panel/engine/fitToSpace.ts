import { isSingleWidgetSurface, surfaceDisplayShape, type PanelSurface } from '../types';

/** Only a round single-widget tile has an inset to give back; every other tile already reaches the display's sides. */
export function panelFitToSpaceAvailable(surface: PanelSurface): boolean {
  return isSingleWidgetSurface(surface) && surfaceDisplayShape(surface) === 'round';
}

/** The stored toggle as it applies to a surface: off by default, and never on where it is not offered. */
export function fitToSpaceActive(surface: PanelSurface, stored: boolean | null | undefined): boolean {
  return stored === true && panelFitToSpaceAvailable(surface);
}
