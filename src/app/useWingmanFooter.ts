import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAppBilling } from '../lib/appBilling';
import { getWingmanActivity, setWingmanScanning, subscribeWingmanActivity } from '../lib/wingmanActivity';
import { fetchScanStatus } from '../api/wingmanScan';
import { WINGMAN_CLOUD_FEATURE } from '../components/views/WingmanPage/wingmanCloud';
import { useScanFindings } from '../components/views/WingmanPage/scan/useScanFindings';
import { unreviewedFlaggedCount } from '../components/views/WingmanPage/scan/scanUtils';
import { getSidebarAppMeta } from './sidebarApps';

export const WINGMAN_APP_KEY = 'wingman';
const SCAN_POLL_MS = 3000;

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
  const [readMs] = useState(() => Date.now());
  const activity = useSyncExternalStore(subscribeWingmanActivity, getWingmanActivity);
  // The Scan tab follows a scan only while it is open; the footer keeps the flag honest after the user leaves it.
  useEffect(() => {
    if (!show || !online || !activity.scanning || wingmanActive) return;
    const id = setInterval(() => { void fetchScanStatus().then(s => { if (s && !s.running) setWingmanScanning(false); }); }, SCAN_POLL_MS);
    return () => clearInterval(id);
  }, [show, online, activity.scanning, wingmanActive]);
  return { show, working: activity.active > 0 || activity.scanning, badge: load.kind === 'ok' ? unreviewedFlaggedCount(load.data, readMs) : 0 };
}
