import { useCallback, useEffect, useRef, useState } from 'react';
import {
  WINGMAN_WIDGETS_TOPIC, approveWingmanWidget, deleteWingmanWidget, fetchWingmanWidgets, renameWingmanWidget, revokeWingmanWidget,
  type WingmanWidget, type WingmanWidgetFrame, type WingmanWidgetGrant,
} from '../api/wingmanWidgets';
import { useTopicCallback } from './useMultiplexSocket';

/**
 * The widgets Wingman made, with their pending and approved access. The service
 * is the source of truth: every change frame refetches the list, and each
 * action applies the widget the service returns.
 */
export function useWingmanWidgets(enabled: boolean, onFrame?: (frame: WingmanWidgetFrame) => void) {
  const [widgets, setWidgets] = useState<WingmanWidget[]>([]);
  const [failed, setFailed] = useState(false);
  // The list has been read from the service at least once since this hook was enabled; an empty list before that says nothing.
  const [loaded, setLoaded] = useState(false);

  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++generation.current;
    const next = await fetchWingmanWidgets().catch(() => null);
    if (next && mine === generation.current) {
      setWidgets(next);
      setLoaded(true);
    }
    return next !== null;
  }, []);

  useEffect(() => {
    if (!enabled) {
      generation.current++;
      setWidgets([]);
      setLoaded(false);
      return;
    }
    void refresh();
  }, [enabled, refresh]);

  useTopicCallback(WINGMAN_WIDGETS_TOPIC, enabled, (raw) => {
    const frame = raw as WingmanWidgetFrame | null;
    if (!frame) return;
    if (frame.kind !== 'error') void refresh();
    onFrame?.(frame);
  });

  const mutate = useCallback(async (request: () => Promise<WingmanWidget | null>) => {
    const updated = await request().catch(() => null);
    generation.current++;
    setFailed(updated === null);
    if (updated) setWidgets(list => list.map(w => (w.id === updated.id ? updated : w)));
    return updated !== null;
  }, []);

  const approve = useCallback((id: string, grant: WingmanWidgetGrant) => mutate(() => approveWingmanWidget(id, grant)), [mutate]);
  const revoke = useCallback((id: string, grant: WingmanWidgetGrant) => mutate(() => revokeWingmanWidget(id, grant)), [mutate]);

  const remove = useCallback(async (id: string) => {
    const resp = await deleteWingmanWidget(id).catch(() => null);
    const ok = resp !== null && !resp.error;
    setFailed(!ok);
    if (ok) setWidgets(list => list.filter(w => w.id !== id));
    return ok;
  }, []);

  /** The service re-checks the name and broadcasts the change, which refetches the list. */
  const rename = useCallback((id: string, name: string) => renameWingmanWidget(id, name).catch(() => ({ kind: 'failed' as const })), []);

  return { widgets, loaded, failed, approve, revoke, remove, rename };
}
