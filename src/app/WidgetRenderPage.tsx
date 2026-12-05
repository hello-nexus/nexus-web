// Capture target for the Wingman render tool. The service's off-screen stream host loads
// /panel/widget-render~<appId>~<size>~<captureId> in a viewport larger than one tile and takes a frame,
// so the image is the real panel renderer drawing one widget with the user's theme. The page reports
// when the widget has mounted and where its tile is, and the service crops the frame to that tile.

import { useEffect, useMemo, useState } from 'react';
import { PanelContent } from '../panel/PanelApp';
import { MultiplexContext, useMultiplexConnection } from '../hooks/useMultiplexSocket';
import { UiSettingsProvider } from '../hooks/useUiSettings';
import { useTranslation } from '../lib/i18n';
import { postService } from '../api/service';
import { useMonitoringStoreBridge } from './monitoringBridge';
import { buildPanelTheme, usePanelPreferences, useResolvedPanelThemeMode } from '../panel/theme/panelTheme';
import { syncedAppThemeMode } from '../lib/settings';
import { getMarketplaceListing, reloadMarketplaceApps, typeForMarketplace } from '../widgets/marketplaceRegistry';
import { useDevError } from '../sandbox/devErrors';
import { getContractDropped, setRenderCapture } from '../sandbox/renderCapture';
import { flushContractScan } from '../sandbox/propContractWatch';
import { reportWidgetSourceIssues, settleHostChecks } from '../sandbox/staticCheck';
import limits from '../../sdk/docs/wingman/limits.json';
import type { PanelLayout, PanelSurface, PanelWidgetSize } from '../panel/types';

export const WIDGET_RENDER_PREFIX = 'widget-render~';

const APP_ID = /^[A-Za-z0-9._-]{1,128}$/;
const CAPTURE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SIZE = /^\d{1,2}x\d{1,2}$/;
const SURFACE: PanelSurface = 'desktop';
const TILE_SELECTOR = '.panel-card[data-widget-type^="app:"]';
// The worker needs time to boot before its first tree; the tile then counts as drawn once the DOM stops changing.
const MIN_MOUNT_MS = 1000;
const QUIET_DOM_MS = 400;
const MAX_MOUNT_MS = 8000;
const POLL_MS = 100;

export interface WidgetRenderTarget {
  appId: string;
  size: PanelWidgetSize;
  captureId: string;
}

/** Reads one path segment; null when it is not a render target. */
export function parseWidgetRenderSegment(segment: string | undefined): WidgetRenderTarget | null {
  if (!segment) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return null;
  }
  if (!decoded.startsWith(WIDGET_RENDER_PREFIX)) return null;
  const [appId, size, captureId, ...rest] = decoded.slice(WIDGET_RENDER_PREFIX.length).split('~');
  if (rest.length > 0 || !appId || !size || !captureId) return null;
  if (!APP_ID.test(appId) || !SIZE.test(size) || !CAPTURE_ID.test(captureId)) return null;
  return { appId, size: size as PanelWidgetSize, captureId };
}

export function widgetRenderLayout(appId: string, size: PanelWidgetSize): PanelLayout {
  return {
    layoutSchemaVersion: 2,
    surface: SURFACE,
    pages: [{ id: 'render', widgets: [{ id: 'render-widget', type: typeForMarketplace(appId), size, col: 0, row: 0 }] }],
  };
}

type ReadyState = 'ready' | 'mount-error' | 'not-found';

const PAINT_MARKER_ID = 'nexus-render-paint';
const PAINT_TOGGLES = 6;

/** Flips a corner marker for a few frames so the capture host gets a frame after ready; the service crop leaves that corner out. */
export function forcePaintOutsideTile(doc: Document = document, raf: (cb: () => void) => unknown = (cb) => requestAnimationFrame(cb)): Promise<void> {
  return new Promise((resolve) => {
    const marker = doc.createElement('div');
    marker.id = PAINT_MARKER_ID;
    marker.setAttribute('aria-hidden', 'true');
    Object.assign(marker.style, { position: 'fixed', right: '0', bottom: '0', width: `${limits.render.paintMarkerPx}px`, height: `${limits.render.paintMarkerPx}px`, pointerEvents: 'none', zIndex: '2147483647', background: '#000' });
    doc.body.appendChild(marker);
    let toggles = 0;
    const step = () => {
      toggles += 1;
      marker.style.background = toggles % 2 === 1 ? '#fff' : '#000';
      if (toggles >= PAINT_TOGGLES) {
        marker.remove();
        resolve();
        return;
      }
      raf(step);
    };
    raf(step);
  });
}

/** Posts the report; resolves true once the service has acknowledged it. */
async function reportReady(captureId: string, state: ReadyState, detail?: string): Promise<boolean> {
  const rect = document.querySelector(TILE_SELECTOR)?.getBoundingClientRect();
  const res = await postService(`/wingman/render/${encodeURIComponent(captureId)}/ready`, {
    state,
    detail,
    // Findings this page withheld before they reached the service, which cannot count what it never received.
    contractDropped: getContractDropped(),
    ...(rect ? { tileX: rect.x, tileY: rect.y, tileWidth: rect.width, tileHeight: rect.height } : {}),
  });
  return res !== null;
}

/** A report the service has stamped is followed by a paint, so a frame exists that is later than it. */
function reportReadyThenPaint(captureId: string, state: ReadyState, detail?: string): void {
  void reportReady(captureId, state, detail).then((acknowledged) => (acknowledged ? forcePaintOutsideTile() : undefined));
}

/** Tells the service once: the widget's error, or the tile has stopped changing after the worker had time to boot. */
function useReadyReport(target: WidgetRenderTarget, listed: boolean | null) {
  const devError = useDevError(target.appId);
  useEffect(() => {
    if (listed === false) { void reportReady(target.captureId, 'not-found'); return undefined; }
    if (listed === null) return undefined;
    if (devError) { reportReadyThenPaint(target.captureId, 'mount-error', devError.message); return undefined; }
    // Started with the page, so the compiler's download and parse overlap the worker's boot instead of delaying the frame.
    const sourceAbort = new AbortController();
    const sourceCheck = reportWidgetSourceIssues(target.appId, sourceAbort.signal);
    let alive = true;
    let tileSeenAt = 0;
    let lastChangeAt = 0;
    let observed: Element | null = null;
    const observer = new MutationObserver(() => { lastChangeAt = performance.now(); });
    const timer = window.setInterval(() => {
      const tile = document.querySelector(TILE_SELECTOR);
      const now = performance.now();
      if (tile && tile !== observed) {
        observer.disconnect();
        observer.observe(tile, { subtree: true, childList: true, attributes: true, characterData: true });
        observed = tile;
        tileSeenAt = lastChangeAt = now;
      }
      if (!tile) return;
      const mountedFor = now - tileSeenAt;
      if (mountedFor >= MAX_MOUNT_MS || (mountedFor >= MIN_MOUNT_MS && now - lastChangeAt >= QUIET_DOM_MS)) {
        window.clearInterval(timer);
        // The frame is taken after ready, so the model is told what is wrong before it: what the host found in the tree it drew,
        // and what the SDK's static check finds in the whole source, including the branches this render never draws. The wait is bounded.
        void settleHostChecks(target.appId, Promise.all([flushContractScan(target.appId), sourceCheck]), undefined, () => sourceAbort.abort())
          .then(() => { if (alive) reportReadyThenPaint(target.captureId, 'ready'); });
      }
    }, POLL_MS);
    return () => { alive = false; sourceAbort.abort(); window.clearInterval(timer); observer.disconnect(); };
  }, [target, listed, devError]);
}

function WidgetRenderContent({ target }: { target: WidgetRenderTarget }) {
  const { t } = useTranslation();
  const [listed, setListed] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void reloadMarketplaceApps().then(() => { if (alive) setListed(!!getMarketplaceListing(target.appId)); });
    return () => { alive = false; };
  }, [target.appId]);
  useReadyReport(target, listed);

  const prefs = usePanelPreferences(true);
  const layout = useMemo(() => widgetRenderLayout(target.appId, target.size), [target]);
  const theme = useMemo(() => buildPanelTheme(prefs, null), [prefs]);
  const mode = useResolvedPanelThemeMode(syncedAppThemeMode(theme.appThemeMode, theme.appResolvedThemeMode));
  const layoutState = useMemo(() => ({ layout, loaded: true, setLayout: () => {} }), [layout]);
  if (listed === null) return null;
  if (!listed) return <div role="alert">{t('marketplace.failedToLoad', { name: target.appId })}</div>;
  return (
    <PanelContent
      surface={SURFACE}
      layoutState={layoutState}
      simulator
      simulatorTheme={theme}
      simulatorThemeMode={mode}
      simulatorSelectedWidgetId={null}
    />
  );
}

export function WidgetRenderPage({ target }: { target: WidgetRenderTarget }) {
  // Set before any widget mounts, so its first dispatch or error already carries the capture.
  useState(() => setRenderCapture(target.captureId));
  const multiplex = useMultiplexConnection(true);
  useMonitoringStoreBridge(multiplex);
  return (
    <MultiplexContext.Provider value={multiplex}>
      <UiSettingsProvider serviceOnline={true} manageDom={false}>
        <WidgetRenderContent target={target} />
      </UiSettingsProvider>
    </MultiplexContext.Provider>
  );
}
