import { useEffect, useRef, type MutableRefObject, type ReactNode } from 'react';
import type { CoolingLayout } from '../../../../api/coolingLayout';
import type { PcSetupRecord } from '../../../../api/pcSetup';
import { useCoolingLayout, type CoolingLayoutApi } from '../../../../hooks/useCoolingLayout';
import { usePcSetupRecord } from '../../../../hooks/usePcSetupRecord';
import { useRadiatorMove, type RadiatorMoveApi } from '../../../../hooks/useRadiatorMove';

export interface AirflowShared {
  layout: CoolingLayoutApi;
  setup: { record: PcSetupRecord | null; loaded: boolean };
  radiator: RadiatorMoveApi;
}

/** What the page's history reads and writes; undefined fields mean "not loaded", which restores nothing. */
export interface AirflowHistoryApi {
  layout: Pick<CoolingLayout, 'directions' | 'bindings'> | null;
  edit: CoolingLayoutApi['edit'];
  mount: string | null | undefined;
  /** Both reads have answered, with a state or without one: a failed read is settled, not pending. */
  settled: boolean;
  move: RadiatorMoveApi['move'];
}

/**
 * Owns the airflow state (layout store, setup record, radiator move) so the page's history can restore it from either view.
 * Its re-renders stay here and in the view it feeds; the page itself never re-renders on a ping or a pending move.
 * The page mounts it only once the view is shown or an entry needs it, so a user who never opens Airflow pays nothing.
 */
export function AirflowHost({ apiRef, onSettled, children }: {
  apiRef: MutableRefObject<AirflowHistoryApi | null>;
  /** Fires once both reads have answered, so a history press that had to wait can run. */
  onSettled?: () => void;
  children: ((shared: AirflowShared) => ReactNode) | null;
}) {
  const layout = useCoolingLayout(true);
  const setup = usePcSetupRecord(true);
  const radiator = useRadiatorMove(setup.record);
  const api: AirflowHistoryApi = {
    layout: layout.settled && !layout.failed ? { directions: layout.layout.directions, bindings: layout.layout.bindings } : null,
    edit: layout.edit,
    mount: setup.record ? radiator.mountChoice : undefined,
    settled: layout.settled && setup.loaded,
    move: radiator.move,
  };
  // Published after commit, and re-published after every one, so a StrictMode mount, cleanup and remount never leaves it empty.
  useEffect(() => {
    apiRef.current = api;
    return () => { apiRef.current = null; };
  });
  // After the publish above, so a press that waited sees the settled state.
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  useEffect(() => { if (api.settled) onSettledRef.current?.(); }, [api.settled]);
  return children ? <>{children({ layout, setup, radiator })}</> : null;
}
