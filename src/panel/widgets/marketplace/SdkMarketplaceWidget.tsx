// Panel entrypoint for an SDK (sandboxed remote-component) marketplace widget -
// the cell surface. Rendered by MarketplaceWidget for every marketplace widget.
//
// Remote-panel safe: the worker can't live-import the widget bundle over the
// relay (the browser ESM loader can't be tunneled), so we fetch widget.mjs as
// BYTES through the relay-aware service client and hand the worker a same-origin
// blob: URL. The brokered nexus.net.fetch likewise routes through the proxy
// (relay-aware). Everything else (worker, MessagePort UI channel, remote-dom)
// runs locally in the panel's browser.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMultiplex, useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { useTranslation } from '../../../lib/i18n';
import { postService } from '../../../api/service';
import { createAppDispatch } from '../../../sandbox/appDispatch';
import { useToastSafe } from '../../../components/common/Toast/Toast';
import { WidgetSettingsBridge, appSettingsTopic, settingDefaults } from '../../../widgets/settingsBridge';
import type { AppInstalledListing } from '../../../widgets/types';
import { SandboxedWidget } from '../../../sandbox/SandboxedWidget';
import { useDetachedPreview, usePanelPreview } from '../common/PanelPreviewContext';
import { usePanelDigitizer, usePanelDisplayBound, usePanelGenericDisplay } from '../common/PanelDisplayBoundContext';
import { useReportOpaque } from '../common/PanelOpaqueContext';
import { useSdkBundle, useSdkRuntime } from './useSdkBundle';
import { DevErrorOverlay, ProtocolMismatchPlaceholder } from './AppPlaceholders';
import { clearDevError, useDevError } from '../../../sandbox/devErrors';
import { protocolMismatch } from '../../../sandbox/protocol';
import { isSideLoadedListing } from '../../../widgets/origin';
import { isStreamedPanelSurface, surfaceInputMode, widgetDisplayShape, type PanelSurface, type PanelWidgetSize } from '../../types';
import { sizeToSpan } from '../../engine/grid';
import styles from './MarketplaceWidget.module.scss';
import { usePanelGlassSurface } from '../common/PanelGlassSurfaceContext';

const USED_PING_INTERVAL_MS = 60 * 60 * 1000;

export interface SdkMarketplaceWidgetProps {
  listing: AppInstalledListing;
  size: PanelWidgetSize;
  instanceId: string;
  /** Worker render surface. 'immersive' spawns a SEPARATE worker (own
   *  keep-alive cache key) so closing the fullscreen overlay never disposes
   *  the tile's live worker. Default 'cell'. */
  sandboxSurface?: 'cell' | 'immersive';
  /** The panel this tile is placed on; feeds the SDK's useDisplay(). Absent
   *  on the desktop-embedded "My Computer" preview, which has no device
   *  record - treated as the desktop dashboard (pointer input). */
  surface?: PanelSurface;
  /** Companion to `surface` for a promoted monitor's per-device digitizer. */
  deviceTouch?: boolean;
  /** Opens this widget's fullscreen immersive view. Only meaningful on the
   *  'cell' surface; backs the SDK's useImmersive().enter. */
  onEnterImmersive?: () => void;
}

export function SdkMarketplaceWidget({ listing, instanceId, sandboxSurface, size, surface, deviceTouch, onEnterImmersive }: SdkMarketplaceWidgetProps) {
  const { t } = useTranslation();
  const preview = usePanelPreview();
  const detached = useDetachedPreview();
  // A catalog or detached preview is attached to no placement: no settings are read, no usage is pinged, no local state is stored.
  // Reads and topics stay live; app data is the app's one shared document, so a detached copy writing to it is expected.
  const unattached = preview || detached;
  const displayBound = usePanelDisplayBound();
  const { entryUrl, wingmanRevision, failed: bundleFailed } = useSdkBundle(listing.id);
  const { runtimeUrl, failed: runtimeFailed } = useSdkRuntime();
  const failed = bundleFailed || runtimeFailed;
  // A rebuilt bundle is a fresh attempt, so the last run's error does not outlive it.
  const devError = useDevError(listing.id);
  useEffect(() => { clearDevError(listing.id); }, [listing.id, entryUrl]);
  const mismatch = protocolMismatch(listing.sdkProtocol);
  const [opaque, setOpaque] = useState(false);
  useReportOpaque(instanceId, opaque && !failed);

  // Per-instance settings via the shared settings bridge. An unattached preview has no instance to ask the
  // service about, so it runs on the manifest defaults.
  const settingsBridge = useMemo(() => (unattached ? null : WidgetSettingsBridge.for(instanceId, listing.id)), [instanceId, listing.id, unattached]);
  const [stored, setSettings] = useState<Record<string, unknown>>(() => settingsBridge?.get() ?? {});
  const settings = useMemo(() => (unattached ? settingDefaults(listing.settings) : stored), [unattached, listing.settings, stored]);
  useEffect(() => {
    if (!settingsBridge) return;
    const release = settingsBridge.retain();
    const unsub = settingsBridge.onChange((v) => setSettings({ ...v }));
    settingsBridge.load().catch(() => { /* the next reconnect or broadcast retries */ });
    return () => { unsub(); release(); };
  }, [settingsBridge]);

  // Cross-device: the service broadcasts the full settings doc after each write. An older service never
  // sends the topic, so this stays inert. apply() skips equal docs, so a local save plus its echo is one update.
  useTopicCallback(appSettingsTopic(instanceId), !unattached, (raw) => {
    const frame = raw as { values?: unknown; revision?: unknown } | null;
    const values = frame?.values;
    if (values && typeof values === 'object' && !Array.isArray(values)) {
      settingsBridge?.apply(values as Record<string, unknown>, typeof frame?.revision === 'number' ? frame.revision : undefined);
    }
  });
  // A broadcast sent while the socket was down is not replayed; re-read on reconnect.
  const connected = useMultiplex()?.connected ?? false;
  const wasConnected = useRef(connected);
  useEffect(() => {
    if (settingsBridge && connected && !wasConnected.current) settingsBridge.load().catch(() => { /* next reconnect retries */ });
    wasConnected.current = connected;
  }, [connected, settingsBridge]);

  // Tells the service the app is running, on mount and hourly while mounted so a kiosk widget that stays up
  // across midnight counts each UTC day. The settings editor deliberately does not do this.
  useEffect(() => {
    if (unattached) return;
    const ping = () => { postService<unknown>(`/apps-api/instance/${encodeURIComponent(instanceId)}/used`, {}).catch(() => {}); };
    ping();
    const timer = setInterval(ping, USED_PING_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [instanceId, unattached]);

  const netFetch = useMemo(() => listing.capabilities['net.fetch'] ?? [], [listing]);
  const sensorsRead = useMemo(() => listing.capabilities['sensors.read'] ?? [], [listing]);
  const mediaImport = useMemo(() => listing.capabilities.mediaImport ?? [], [listing]);
  const appData = !!listing.capabilities.appData;
  const audio = !!listing.capabilities.audio;
  const glass = usePanelGlassSurface(surface);
  const streamed = glass != null && isStreamedPanelSurface(glass, displayBound);
  const displayShape = widgetDisplayShape(size);
  const digitizer = usePanelDigitizer();
  const genericDisplay = usePanelGenericDisplay();
  // A generic display without a digitizer is driven by its mouse; a known display keeps its own answer.
  const displayInput = genericDisplay && digitizer !== true
    ? 'pointer'
    : surfaceInputMode(surface ?? 'desktop', deviceTouch);
  // The fullscreen view has no grid span.
  const displayCells = useMemo(() => (sandboxSurface === 'immersive' ? undefined : sizeToSpan(size)), [sandboxSurface, size]);

  // Gated host action: POST /apps-api/dispatch (relay-aware). Returns the
  // { ok, result } envelope so the worker's useDispatch / useHostAction work.
  const { push } = useToastSafe();
  const dispatchAllow = listing.capabilities.dispatch;
  const onDispatch = useMemo(
    () => createAppDispatch({
      appId: listing.id,
      appName: listing.name,
      allowed: dispatchAllow ?? [],
      unattached,
      onSupportBundleFailed: () => push({ title: t('settings.diagnostics.supportBundleFailed') }),
    }),
    [listing.id, listing.name, dispatchAllow, unattached, push, t],
  );
  useEffect(() => () => onDispatch.dispose(), [onDispatch]);

  if (mismatch) return <ProtocolMismatchPlaceholder name={listing.name} {...mismatch} />;
  if (devError && isSideLoadedListing(listing)) return <DevErrorOverlay name={listing.name} error={devError} />;
  if (failed) return <div className={styles.empty}>{t('marketplace.failedToLoad', { name: listing.name })}</div>;
  if (!entryUrl || !runtimeUrl) return <div className={styles.empty}>{t('marketplace.loading', { name: listing.name })}</div>;

  return (
    <SandboxedWidget
      runtimeUrl={runtimeUrl}
      entryUrl={entryUrl}
      wingmanRevision={wingmanRevision}
      widgetId={listing.id}
      instanceId={instanceId}
      surface={sandboxSurface}
      settings={settings}
      netFetch={netFetch}
      sensorsRead={sensorsRead}
      mediaImport={mediaImport}
      appData={appData}
      audio={audio}
      streamed={streamed}
      displayShape={displayShape}
      displayInput={displayInput}
      displayCells={displayCells}
      preview={preview}
      detached={detached}
      onDispatch={onDispatch}
      dispatchAllow={dispatchAllow}
      onEnterImmersive={onEnterImmersive}
      onOpaqueChange={setOpaque}
    />
  );
}
