import { useEffect, useSyncExternalStore } from 'react';
import { useAppBilling } from '../lib/appBilling';
import { getWingmanActivity, setWingmanScanning, subscribeWingmanActivity } from '../lib/wingmanActivity';
import { fetchScanStatus } from '../api/wingmanScan';
import { WINGMAN_CLOUD_FEATURE } from '../components/views/WingmanPage/wingmanCloud';
import { useScanFindings } from '../components/views/WingmanPage/scan/useScanFindings';
import { unreviewedFlaggedCount } from '../components/views/WingmanPage/scan/scanUtils';
import { getSidebarAppMeta } from './sidebarApps';

export const WINGMAN_APP_KEY = 'wingman';
const SCAN_POLL_MS = 5000;

export interface WingmanFooter {
  /** Wingman Pro is active and the Wingman page exists in this build: the row replaces the menu entry. */
  show: boolean;
  /** Wingman is working: a chat reply streaming, a widget being built, or a scan running. */
  working: boolean;
  /** Unreviewed flagged Scan findings; 0 when none or Scan is unavailable. */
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
  // The footer follows the scan itself, whichever page is open: the Scan tab only follows a scan while it is mounted,
  // and the first scan starts on its own.
  useEffect(() => {
    if (!show || !online) return;
    let alive = true;
    const read = () => { void fetchScanStatus().then(s => { if (alive && s) setWingmanScanning(s.running); }); };
    read();
    const id = setInterval(read, SCAN_POLL_MS);
    return () => { alive = false; clearInterval(id); };
  }, [show, online]);
  return { show, working: activity.active > 0 || activity.scanning, badge: load.kind === 'ok' ? unreviewedFlaggedCount(load.data) : 0 };
}
