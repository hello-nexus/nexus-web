import { useEffect, useMemo, useState } from 'react';
import type { ScanFindings, ScanItem } from '../../../../api/wingmanScan';
import { sortItems, unseenFlaggedItems } from './scanUtils';

/**
 * The new findings of this visit: what was unseen when the page opened plus anything that arrives while it stays open.
 * Marking them seen does not drop them, so they stay on screen until the next visit; one the user marked as kept or that
 * left the PC does go.
 */
export function useVisitNew(findings: ScanFindings | null): ScanItem[] {
  const current = useMemo(() => (findings ? unseenFlaggedItems(findings).map(i => i.key) : []), [findings]);
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (current.some(k => !kept.has(k))) setKept(prev => new Set([...prev, ...current]));
  }, [current, kept]);
  return useMemo(() => {
    if (!findings || !findings.supported) return [];
    const keys = new Set([...kept, ...current]);
    return sortItems(findings.items.filter(i => keys.has(i.key) && i.status === 'present' && i.flagged && !i.mark));
  }, [findings, kept, current]);
}
