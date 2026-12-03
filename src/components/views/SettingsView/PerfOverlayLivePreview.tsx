import type { PerfOverlayState } from '../../../api/perfOverlay';
import { applyDrafts, useDrafts, type PerfOverlayDrafts } from './perfOverlayDrafts';
import { presetFieldsOf } from './perfOverlayMetrics';
import { PerfOverlayPreview } from './PerfOverlayPreview';

/** The big preview: the saved state with any control draft laid over it, so it follows a drag frame by frame. Offsets live on the Position map. */
export function PerfOverlayLivePreview({ state, store }: { state: PerfOverlayState; store: PerfOverlayDrafts }) {
  const view = applyDrafts(state, useDrafts(store));
  return (
    <PerfOverlayPreview
      look={presetFieldsOf(view)}
      catalog={state.catalog}
      variant="screen"
      corner={view.corner}
      scalePercent={view.scalePercent}
    />
  );
}
