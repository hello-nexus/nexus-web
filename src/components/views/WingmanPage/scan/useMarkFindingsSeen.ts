import { useEffect, useRef, useState } from 'react';
import { markScanSeen, scanSeenSupported, seenKeyPostable } from '../../../../api/wingmanScan';
import { addOptimisticSeen, removeOptimisticSeen } from './scanFindingsStore';

const isVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

interface MarkSeenArgs {
  /** The unseen items the page is showing right now and nothing else: what it did not show stays unseen. Empty for an older service. */
  keys: readonly string[];
  /** The copy these keys come from was read while the window was hidden. */
  loadedHidden: boolean;
  /** Reads the findings again for everyone. */
  refresh: () => Promise<void>;
}

/**
 * Tells the service which findings the user was shown, once the window is visible. Once per key per visit: a finding
 * that arrives while the page stays open is posted when it is shown, and a failed call is not retried. A copy read
 * while the window was hidden is read again first, and the keys come from the fresh one. The sidebar badge drops at
 * once and the keys are handed back if the call fails. A service with no such route (404) is never asked again.
 */
export function useMarkFindingsSeen({ keys, loadedHidden, refresh }: MarkSeenArgs): void {
  const posted = useRef<Set<string>>(new Set());
  const [visible, setVisible] = useState(isVisible);
  useEffect(() => {
    const onChange = () => setVisible(isVisible());
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  useEffect(() => {
    if (visible && loadedHidden) void refresh();
  }, [visible, loadedHidden, refresh]);
  useEffect(() => {
    if (!visible || loadedHidden || !scanSeenSupported()) return;
    const fresh = keys.filter(k => seenKeyPostable(k) && !posted.current.has(k));
    if (fresh.length === 0) return;
    fresh.forEach(k => posted.current.add(k));
    addOptimisticSeen(fresh);
    void markScanSeen(fresh).then(({ unmarked }) => { if (unmarked.length > 0) removeOptimisticSeen(unmarked); }, () => removeOptimisticSeen(fresh));
  }, [visible, loadedHidden, keys]);
}
