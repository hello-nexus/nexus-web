import { savePreferences } from './profiles';
import type { PanelLayout } from '../panel/types';

/**
 * The one way the web writes the dashboard layout. `baseRevision` is the
 * `dashboardRevision` of the read the layout was built from (not a fresh one),
 * so the service can keep a widget it placed after that read.
 */
export function saveDashboardLayout(layout: PanelLayout, baseRevision: number | undefined) {
  return savePreferences({
    panel: { dashboardLayout: layout },
    ...(baseRevision !== undefined ? { dashboardBaseRevision: baseRevision } : {}),
  });
}
