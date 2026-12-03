import type { PerfOverlayState } from '../../../api/perfOverlay';
import { presetFieldsOf, usesHorizontalOffset } from './perfOverlayMetrics';
import { useDrafts, type PerfOverlayDrafts } from './perfOverlayDrafts';
import { PerfOverlayPreview } from './PerfOverlayPreview';

/** The big preview: the saved state with any slider draft laid over it, so it follows a drag frame by frame. */
export function PerfOverlayLivePreview({ state, store }: { state: PerfOverlayState; store: PerfOverlayDrafts }) {
  const view = { ...state, ...useDrafts(store) };
  return (
    <PerfOverlayPreview
      look={presetFieldsOf(view)}
      catalog={state.catalog}
      variant="screen"
      corner={view.corner}
      scalePercent={view.scalePercent}
      offsetX={usesHorizontalOffset(view.corner) ? view.offsetX : 0}
      offsetY={view.offsetY}
    />
  );
}
