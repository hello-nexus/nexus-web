import { HORIZON_FAMILY, MERIDIAN_FAMILY, type PanelWidgetSize } from '../types';

export interface FamilyDefaultWidget {
  type: string;
  size: PanelWidgetSize;
  col: number;
  row: number;
  config?: Record<string, string | number | boolean>;
}

// Starter widgets a fresh panel of a family gets in place of its surface default; a stored layout always wins.
export const PANEL_FAMILY_DEFAULT_WIDGETS: Readonly<Record<string, readonly FamilyDefaultWidget[]>> = {
  // Portrait stack for the default size: the bottom row is the last row, the gap above it shows the background. The service seeds the same stack (PanelLayoutDefaults.StripSeedFor).
  [HORIZON_FAMILY]: [
    { type: 'clock', size: '4x4', col: 0, row: 0, config: { design: 'digital', layout: 'stacked', showDate: true } },
    { type: 'calendar', size: '4x2', col: 0, row: 4 },
    { type: 'monitoring', size: '2x2', col: 0, row: 6, config: { slotCount: 1, slot0_device: 'quick', slot0_sensor: 'summary/cpu-usage', slot0_design: 'sparkline' } },
    { type: 'weather', size: '2x2', col: 2, row: 6 },
    { type: 'media', size: '4x4', col: 0, row: 8 },
    { type: 'deck', size: '4x1', col: 0, row: 15 },
  ],
  // The same widgets in a row: the Meridian is used in landscape.
  [MERIDIAN_FAMILY]: [
    { type: 'clock', size: '4x4', col: 0, row: 0, config: { design: 'digital', layout: 'stacked', showDate: true } },
    { type: 'calendar', size: '4x2', col: 4, row: 0 },
    { type: 'monitoring', size: '2x2', col: 4, row: 2, config: { slotCount: 1, slot0_device: 'quick', slot0_sensor: 'summary/cpu-usage', slot0_design: 'sparkline' } },
    { type: 'weather', size: '2x2', col: 6, row: 2 },
    { type: 'media', size: '4x4', col: 8, row: 0 },
    { type: 'deck', size: '4x1', col: 12, row: 3 },
  ],
};

/** The family's starter widgets, if any. A Meridian turned to portrait takes the Horizon stack. */
export function familyDefaultWidgets(family: string | undefined, landscape?: boolean): readonly FamilyDefaultWidget[] | undefined {
  if (!family) return undefined;
  return PANEL_FAMILY_DEFAULT_WIDGETS[family === MERIDIAN_FAMILY && landscape === false ? HORIZON_FAMILY : family];
}
