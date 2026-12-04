// Places widgets Wingman created on the dashboard the user is looking at.
// The service only broadcasts the request and grids differ per surface, so the
// dashboard takes queued requests itself while it is visible and focused.

import { useCallback, useEffect, useRef } from 'react';
import { getMarketplaceListing, reloadMarketplaceApps, subscribeMarketplaceRegistry, typeForMarketplace } from '../../widgets/marketplaceRegistry';
import { lookupApp } from '../widgets/registry';
import type { PanelLayout } from '../types';
import type { PaginateCapacity } from './paginate';
import { placementSizes, planWingmanPlacement } from './wingmanPlacement';
import { pendingPlacements, subscribePlacements, takeExpiredPlacements, takePlacement } from './wingmanPlacementQueue';

interface UseWingmanWidgetPlacementArgs {
  enabled: boolean;
  layoutLoaded: boolean;
  layout: PanelLayout;
  setLayout: (next: PanelLayout) => void;
  capacity: PaginateCapacity;
  /** A queued request that could not be placed: no room, already placed, or it expired. `name` is the widget's name when known. */
  onDropped?: (appId: string, name: string) => void;
}

export function useWingmanWidgetPlacement({ enabled, layoutLoaded, layout, setLayout, capacity, onDropped }: UseWingmanWidgetPlacementArgs): void {
  const latest = useRef({ layout, setLayout, capacity, layoutLoaded, onDropped });
  latest.current = { layout, setLayout, capacity, layoutLoaded, onDropped };
  const draining = useRef(false);

  const drain = useCallback(async () => {
    if (draining.current || !latest.current.layoutLoaded) return;
    if (document.visibilityState === 'hidden' || !document.hasFocus()) return;
    draining.current = true;
    try {
      for (const gone of takeExpiredPlacements()) latest.current.onDropped?.(gone.appId, getMarketplaceListing(gone.appId)?.name ?? gone.appId);
      if (pendingPlacements().length === 0) return;
      // The registry must know the new app before the layout normalizer sees its type; a failed reload leaves the requests queued.
      if (!(await reloadMarketplaceApps())) return;
      for (const request of pendingPlacements()) {
        // A request whose listing has not loaded yet stays queued until it expires.
        const listing = getMarketplaceListing(request.appId);
        if (!listing || !takePlacement(request.requestId)) continue;
        const type = typeForMarketplace(request.appId);
        const { layout: current, setLayout: apply, capacity: cap, onDropped: dropped } = latest.current;
        const alreadyPlaced = !!listing.singleInstance && current.pages.some(p => p.widgets.some(w => w.type === type));
        const next = alreadyPlaced ? null : planWingmanPlacement(current, type, placementSizes(listing, request.size), cap, (s) => lookupApp(type)?.meta.defaultConfig?.(s));
        if (!next) { dropped?.(request.appId, listing.name); continue; }
        // Later requests in this pass build on this one before a render catches up.
        latest.current.layout = next;
        apply(next);
      }
    } finally {
      draining.current = false;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void drain();
    const run = () => { void drain(); };
    window.addEventListener('focus', run);
    document.addEventListener('visibilitychange', run);
    const unsubscribe = subscribePlacements(run);
    // A request whose widget was not listed yet is retried when the registry next changes.
    const unsubscribeRegistry = subscribeMarketplaceRegistry(run);
    return () => {
      window.removeEventListener('focus', run);
      document.removeEventListener('visibilitychange', run);
      unsubscribe();
      unsubscribeRegistry();
    };
  }, [enabled, layoutLoaded, drain]);
}
