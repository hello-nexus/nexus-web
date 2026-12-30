import { canEditFreeText, panelKeyboard, type PanelInputFacts, type PanelKeyboard, type PanelSurface } from '../../types';
import { usePanelDigitizer, usePanelDisplayBound } from './PanelDisplayBoundContext';
import { usePanelGlassSurface } from './PanelGlassSurfaceContext';

// `surface` is the layout surface a caller holds; the rule keys on the glass PanelApp provides.
function usePanelInputFacts(surface: PanelSurface | undefined): [PanelSurface | undefined, PanelInputFacts] {
  const glass = usePanelGlassSurface(surface);
  const displayBound = usePanelDisplayBound();
  const deviceTouch = usePanelDigitizer();
  return [glass, { displayBound, deviceTouch }];
}

export function usePanelKeyboard(surface: PanelSurface): PanelKeyboard {
  const [glass, input] = usePanelInputFacts(surface);
  return panelKeyboard(glass ?? surface, input);
}

/** Whether free-text fields (searches, renames, typed values) may render in this panel's settings sheets. */
export function useCanEditFreeText(surface?: PanelSurface, desktopEditor?: boolean): boolean {
  const [glass, input] = usePanelInputFacts(surface);
  return canEditFreeText(glass, desktopEditor, input);
}
