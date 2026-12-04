import { useEffect, useState } from 'react';
import { fetchPerfOverlaySources, type PerfOverlaySources } from '../../../api/perfOverlay';

/**
 * The metrics and hardware sensors the picker can offer, read when the modal opens and not before: the list is
 * long and only the picker needs it. A failed read leaves null, and the rows fall back to what they carry.
 */
export function usePerfOverlaySources(open: boolean, serviceOnline: boolean): { sources: PerfOverlaySources | null } {
  const [sources, setSources] = useState<PerfOverlaySources | null>(null);

  useEffect(() => {
    if (!open || !serviceOnline) return;
    let cancelled = false;
    void fetchPerfOverlaySources()
      .then(next => { if (!cancelled && next) setSources(next); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, serviceOnline]);

  return { sources };
}
