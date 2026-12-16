import { useEffect, useRef, useState } from 'react';
import { markScanSeen, scanSeenSupported, type ScanFindings } from '../../../../api/wingmanScan';
import { addSeenKeys, removeSeenKeys } from '../../../../lib/wingmanSeen';
import { isUnseen } from './scanUtils';

const isVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/**
 * Tells the service the user has looked once the findings are on screen: loaded, supported, and the window visible.
 * One call per visit for what was unseen then; a finding that arrives while the page stays open is shown on arrival and
 * counts as unseen until then, so it earns one more call. A failed call is not retried within the visit, and a service
 * that has no such route is never asked again. The sidebar badge drops at once and comes back if the call fails.
 */
export function useMarkFindingsSeen(findings: ScanFindings | null): void {
  const posted = useRef<Set<string>>(new Set());
  const [visible, setVisible] = useState(isVisible);
  useEffect(() => {
    const onChange = () => setVisible(isVisible());
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  useEffect(() => {
    // `seenUtcMs` is how a service says it keeps the record; without it the badge keeps counting by `isNew`.
    if (!visible || !findings || !findings.supported || findings.seenUtcMs === undefined || !scanSeenSupported()) return;
    const keys = findings.items.filter(i => i.status === 'present' && isUnseen(i) && !posted.current.has(i.key)).map(i => i.key);
    if (keys.length === 0) return;
    keys.forEach(k => posted.current.add(k));
    addSeenKeys(keys);
    void markScanSeen().then(result => { if (result !== 'ok') removeSeenKeys(keys); }, () => removeSeenKeys(keys));
  }, [visible, findings]);
}
