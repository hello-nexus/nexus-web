import { useCallback } from 'react';
import { WINGMAN_WIDGETS_TOPIC, type WingmanWidgetFrame } from '../api/wingmanWidgets';
import { useTopicCallback } from '../hooks/useMultiplexSocket';
import { enqueuePlacement } from '../panel/engine/wingmanPlacementQueue';
import { DEV_TOOLS } from '../lib/devTools';

// Mounted at the layout root so a request made from any page is kept until a dashboard can take it.
export function WingmanPlacementQueue() {
  const onFrame = useCallback((raw: unknown) => {
    const frame = raw as WingmanWidgetFrame | null;
    if (!frame || frame.kind !== 'place' || !frame.appId || !frame.requestId) return;
    enqueuePlacement({ requestId: frame.requestId, appId: frame.appId, size: frame.size });
  }, []);
  useTopicCallback(WINGMAN_WIDGETS_TOPIC, DEV_TOOLS, onFrame);
  return null;
}
