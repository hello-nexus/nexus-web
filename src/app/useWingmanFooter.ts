import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAppBilling } from '../lib/appBilling';
import { getSeenKeys, subscribeSeenKeys } from '../lib/wingmanSeen';
import { getWingmanActivity, setWingmanScanning, subscribeWingmanActivity } from '../lib/wingmanActivity';
import { fetchScanStatus } from '../api/wingmanScan';
import { WINGMAN_CLOUD_FEATURE } from '../components/views/WingmanPage/wingmanCloud';
import { useScanFindings } from '../components/views/WingmanPage/scan/useScanFindings';
import { unreviewedFlaggedCount } from '../components/views/WingmanPage/scan/scanUtils';
import { getSidebarAppMeta } from './sidebarApps';

export const WINGMAN_APP_KEY = 'wingman';
const SCAN_POLL_FAST_MS = 5000;
const SCAN_POLL_IDLE_MS = 60_000;

export interface WingmanFooter {
  /** Wingman Pro is active and the Wingman page exists in this build: the row replaces the menu entry. */
  show: boolean;
  /** Wingman is working: a chat reply streaming, a widget being built, or a scan running. */
  working: boolean;
  /** Flagged Scan findings the user has not looked at yet; 0 when none or Scan is unavailable. */
  badge: number;
}

/** The footer Wingman row's state: the same entitlement as the Wingman Pro gate, the billing read's usage, and the Scan findings. */
export function useWingmanFooter(online: boolean, wingmanActive: boolean): WingmanFooter {
  const { access } = useAppBilling();
  const entitled = access.status === 'on' && access.me.features.includes(WINGMAN_CLOUD_FEATURE);
  const show = entitled && getSidebarAppMeta(WINGMAN_APP_KEY) !== null;
  const { load, refresh } = useScanFindings(show && online);
  // The user may mark or clear findings on the Wingman page; read again when they leave it.
  useEffect(() => { if (show && online && !wingmanActive) void refresh(); }, [show, online, wingmanActive, refresh]);
  const activity = useSyncExternalStore(subscribeWingmanActivity, getWingmanActivity);
  // The Wingman page reports what it showed at once, so the badge drops without leaving the page.
  const seenKeys = useSyncExternalStore(subscribeSeenKeys, getSeenKeys);
  // The footer follows the scan itself, whichever page is open: the Scan tab only follows a scan while it is mounted,
  // and the first scan starts on its own. Quick while a scan or clean-up runs, slow when idle, paused while the window is
  // hidden, and over for good once the service has no Scan routes or Scan does not run here.
  const [unavailable, setUnavailable] = useState(false);
  const cleanupActive = load.kind === 'ok' && !!load.data.activeCleanupJobId;
  const fast = activity.scanning || cleanupActive;
  const cleanupRef = useRef(cleanupActive);
  const refreshRef = useRef(refresh);
  useEffect(() => { cleanupRef.current = cleanupActive; refreshRef.current = refresh; });
  useEffect(() => {
    if (!show || !online || unavailable) return;
    let alive = true;
    const read = () => {
      if (document.visibilityState === 'hidden') return;
      // While a clean-up is the reason for the quick rate, read the findings too: that is what tells the footer the job ended,
      // and without it the rate would stay quick for as long as the Wingman page is open.
      if (cleanupRef.current) void refreshRef.current();
      void fetchScanStatus().then(s => {
        if (!alive || !s) return;
        if (s.unavailable) { setWingmanScanning(false); setUnavailable(true); return; }
        setWingmanScanning(s.running);
      });
    };
    read();
    const id = setInterval(read, fast ? SCAN_POLL_FAST_MS : SCAN_POLL_IDLE_MS);
    document.addEventListener('visibilitychange', read);
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', read); };
  }, [show, online, unavailable, fast]);
  return { show, working: activity.active > 0 || activity.scanning, badge: load.kind === 'ok' ? unreviewedFlaggedCount(load.data, seenKeys) : 0 };
}
