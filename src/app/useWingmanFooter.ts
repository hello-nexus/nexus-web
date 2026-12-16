import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAppBilling } from '../lib/appBilling';
import { getWingmanActivity, setWingmanScanning, subscribeWingmanActivity } from '../lib/wingmanActivity';
import { fetchScanStatus } from '../api/wingmanScan';
import { WINGMAN_CLOUD_FEATURE } from '../components/views/WingmanPage/wingmanCloud';
import { useScanFindings } from '../components/views/WingmanPage/scan/useScanFindings';
import { seenTracked, unreviewedFlaggedCount } from '../components/views/WingmanPage/scan/scanUtils';
import { getSidebarAppMeta } from './sidebarApps';

export const WINGMAN_APP_KEY = 'wingman';
const SCAN_POLL_FAST_MS = 5000;
const SCAN_POLL_IDLE_MS = 60_000;

export interface WingmanFooter {
  /** The Wingman page exists in this build: the footer row is its only entry, with or without Wingman Pro. */
  show: boolean;
  /** Wingman is working: a chat reply streaming, a widget being built, or a scan running. */
  working: boolean;
  /** Flagged Scan findings the user has not looked at yet; 0 when none or Scan is unavailable. */
  badge: number;
  /** The service records what the user has seen, so the badge can say "since you last looked". */
  badgeTracked: boolean;
}

/** The footer Wingman row's state: the same entitlement as the Wingman Pro gate, the billing read's usage, and the Scan findings. */
export function useWingmanFooter(online: boolean, wingmanActive: boolean): WingmanFooter {
  const { access } = useAppBilling();
  const entitled = access.status === 'on' && access.me.features.includes(WINGMAN_CLOUD_FEATURE);
  // The row stays for everyone who has the page (it advertises Wingman Pro); only an entitled account reads Scan findings or polls.
  const show = getSidebarAppMeta(WINGMAN_APP_KEY) !== null;
  const reads = entitled && show;
  const { load, reload: refresh, refreshQuiet } = useScanFindings(reads && online);
  // The user may mark or clear findings on the Wingman page; read again when they leave it.
  useEffect(() => { if (reads && online && !wingmanActive) void refresh(); }, [reads, online, wingmanActive, refresh]);
  // A finding made while another page is open (the daily check, a second window) must reach the badge: read again when the
  // Wingman page opens, when a scan finishes, and when the window comes back. The status response carries no change signal
  // (no last scan or check time), so there is no timer on the full findings.
  useEffect(() => {
    if (!reads || !online || !wingmanActive) return;
    void refresh();
  }, [reads, online, wingmanActive, refresh]);
  const activity = useSyncExternalStore(subscribeWingmanActivity, getWingmanActivity);
  // The footer follows the scan itself, whichever page is open: the Scan tab only follows a scan while it is mounted,
  // and the first scan starts on its own. Quick while a scan or clean-up runs, slow when idle, paused while the window is
  // hidden, and over for good once the service has no Scan routes or Scan does not run here.
  const [unavailable, setUnavailable] = useState(false);
  const cleanupActive = load.kind === 'ok' && !!load.data.activeCleanupJobId;
  const fast = activity.scanning || cleanupActive;
  const wasScanning = useRef(activity.scanning);
  useEffect(() => {
    // The scan changed the data, so a read already in flight may hold the old copy: always read anew.
    if (wasScanning.current && !activity.scanning && reads && online) void refreshQuiet();
    wasScanning.current = activity.scanning;
  }, [activity.scanning, reads, online, refreshQuiet]);
  useEffect(() => {
    if (!reads || !online) return;
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshQuiet(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reads, online, refreshQuiet]);
  const cleanupRef = useRef(cleanupActive);
  const refreshRef = useRef(refresh);
  useEffect(() => { cleanupRef.current = cleanupActive; refreshRef.current = refresh; });
  useEffect(() => {
    if (!reads || !online || unavailable) return;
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
  }, [reads, online, unavailable, fast]);
  return { show, working: activity.active > 0 || activity.scanning, badge: reads && load.kind === 'ok' ? unreviewedFlaggedCount(load.data) : 0, badgeTracked: reads && load.kind === 'ok' && seenTracked(load.data) };
}
