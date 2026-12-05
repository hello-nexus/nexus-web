import { useCallback, useEffect, useState } from 'react';
import { fetchPreferences } from '../../../api/profiles';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { onLayoutChanged } from '../../../panel/engine/panelSync';
import type { PanelLayout } from '../../../panel/types';

/** The dashboard's stored layout, read only; null until it loads or when the read fails. Refreshes when the layout changes. */
export function useDashboardLayoutRead(enabled: boolean): PanelLayout | null {
  const [layout, setLayout] = useState<PanelLayout | null>(null);
  const load = useCallback(() => {
    void fetchPreferences()
      .then(prefs => setLayout(prefs?.panel?.dashboardLayout ?? null))
      .catch(() => setLayout(null));
  }, []);
  useEffect(() => {
    if (!enabled) return;
    load();
    return onLayoutChanged(load);
  }, [enabled, load]);
  useTopicCallback('prefs', enabled, load);
  return layout;
}
