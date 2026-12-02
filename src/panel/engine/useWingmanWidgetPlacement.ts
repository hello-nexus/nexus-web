// Places a widget Wingman created on the dashboard the user is looking at.
// The service only broadcasts the request: it does not know which dashboard is
// open, and grids differ per surface. Mounted by the embedded desktop
// dashboard, so with no dashboard open the request is simply not acted on.

import { useCallback, useRef } from 'react';
import { WINGMAN_WIDGETS_TOPIC, type WingmanWidgetFrame } from '../../api/wingmanWidgets';
import { useTopicCallback } from '../../hooks/useMultiplexSocket';
import { getMarketplaceListing, reloadMarketplaceApps, typeForMarketplace } from '../../widgets/marketplaceRegistry';
import { lookupApp } from '../widgets/registry';
import type { PanelLayout } from '../types';
import type { PaginateCapacity } from './paginate';
import { claimPlacement, placementSizes, planWingmanPlacement } from './wingmanPlacement';

interface UseWingmanWidgetPlacementArgs {
  enabled: boolean;
  layoutLoaded: boolean;
  layout: PanelLayout;
  setLayout: (next: PanelLayout) => void;
  capacity: PaginateCapacity;
}

export function useWingmanWidgetPlacement({ enabled, layoutLoaded, layout, setLayout, capacity }: UseWingmanWidgetPlacementArgs): void {
  const latest = useRef({ layout, setLayout, capacity });
  latest.current = { layout, setLayout, capacity };

  const onFrame = useCallback((raw: unknown) => {
    const frame = raw as WingmanWidgetFrame | null;
    if (!frame || frame.kind !== 'place' || !frame.appId || !frame.requestId) return;
    // A hidden window is not the dashboard the user is on, and a layout still loading cannot take the widget.
    if (!layoutLoaded || document.visibilityState === 'hidden') return;
    if (!claimPlacement(frame.requestId)) return;
    const { appId, size } = frame;
    // The registry must know the new app before the layout normalizer sees its type.
    void reloadMarketplaceApps().then(() => {
      const listing = getMarketplaceListing(appId);
      if (!listing) return;
      const type = typeForMarketplace(appId);
      const { layout: current, setLayout: apply, capacity: cap } = latest.current;
      if (current.pages.some(p => p.widgets.some(w => w.type === type)) && listing.singleInstance) return;
      const next = planWingmanPlacement(current, type, placementSizes(listing, size), cap, (s) => lookupApp(type)?.meta.defaultConfig?.(s));
      if (next) apply(next);
    });
  }, [layoutLoaded]);

  useTopicCallback(WINGMAN_WIDGETS_TOPIC, enabled, onFrame);
}
