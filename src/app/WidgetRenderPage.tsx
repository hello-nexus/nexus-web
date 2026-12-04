// Capture target for the Wingman render tool. The service's off-screen stream
// host loads /panel/widget-render~<appId>~<size> in a viewport sized to one
// tile and takes a frame, so the image is the real panel renderer drawing one
// widget at its real size, not an approximation.

import { useEffect, useMemo, useState } from 'react';
import { PanelContent } from '../panel/PanelApp';
import { MultiplexContext, useMultiplexConnection } from '../hooks/useMultiplexSocket';
import { UiSettingsProvider } from '../hooks/useUiSettings';
import { useTranslation } from '../lib/i18n';
import { useMonitoringStoreBridge } from './monitoringBridge';
import { buildPanelTheme } from '../panel/theme/panelTheme';
import { getMarketplaceListing, reloadMarketplaceApps, typeForMarketplace } from '../widgets/marketplaceRegistry';
import type { PanelLayout, PanelSurface, PanelWidgetSize } from '../panel/types';

export const WIDGET_RENDER_PREFIX = 'widget-render~';

const APP_ID = /^[A-Za-z0-9._-]{1,128}$/;
const SIZE = /^\d{1,2}x\d{1,2}$/;
const SURFACE: PanelSurface = 'desktop';
const THEME_MODE = 'dark' as const;

export interface WidgetRenderTarget {
  appId: string;
  size: PanelWidgetSize;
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
  const [appId, size, ...rest] = decoded.slice(WIDGET_RENDER_PREFIX.length).split('~');
  if (rest.length > 0 || !appId || !size || !APP_ID.test(appId) || !SIZE.test(size)) return null;
  return { appId, size: size as PanelWidgetSize };
}

export function widgetRenderLayout(appId: string, size: PanelWidgetSize): PanelLayout {
  return {
    layoutSchemaVersion: 2,
    surface: SURFACE,
    pages: [{ id: 'render', widgets: [{ id: 'render-widget', type: typeForMarketplace(appId), size, col: 0, row: 0 }] }],
  };
}

function WidgetRenderContent({ target }: { target: WidgetRenderTarget }) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    void reloadMarketplaceApps().then(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, []);
  const layout = useMemo(() => widgetRenderLayout(target.appId, target.size), [target]);
  const theme = useMemo(() => ({ ...buildPanelTheme(null, null), themeMode: THEME_MODE, appThemeMode: THEME_MODE }), []);
  const layoutState = useMemo(() => ({ layout, loaded: true, setLayout: () => {} }), [layout]);
  if (!loaded) return null;
  if (!getMarketplaceListing(target.appId)) return <div role="alert">{t('marketplace.failedToLoad', { name: target.appId })}</div>;
  return (
    <PanelContent
      surface={SURFACE}
      layoutState={layoutState}
      simulator
      simulatorTheme={theme}
      simulatorThemeMode={THEME_MODE}
      simulatorSelectedWidgetId={null}
    />
  );
}

export function WidgetRenderPage({ target }: { target: WidgetRenderTarget }) {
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
