// Desktop section view for a page-capable SDK widget. Rendered by
// Dashboard.renderSystemView when the user clicks through a marketplace tile
// whose manifest declares `page: true`. Spawns the SAME bundle's `page` surface
// (a separate worker render via mount({ cell, page })) and fills the section
// content area with its remote tree - e.g. the clock's day/night world map.

import { useEffect, useMemo } from 'react';
import { useTranslation } from '../../../lib/i18n';
import { postService } from '../../../api/service';
import { isAssistMode } from '../../../api/assistTransport';
import { createAppDispatch } from '../../../sandbox/appDispatch';
import { useToastSafe } from '../../../components/common/Toast/Toast';
import { DEV_TOOLS } from '../../../lib/devTools';
import { getMarketplaceListing, marketplaceIdFromType } from '../../../widgets/marketplaceRegistry';
import { SandboxedWidget } from '../../../sandbox/SandboxedWidget';
import { useSdkBundle, useSdkRuntime } from './useSdkBundle';
import styles from './MarketplaceWidget.module.scss';

export interface SdkMarketplacePageProps {
  /** The marketplace widget type, e.g. `app:com.hellonexus.weather`. */
  type: string;
}

export function SdkMarketplacePage({ type }: SdkMarketplacePageProps) {
  const { t } = useTranslation();
  const assistMode = isAssistMode();
  const id = marketplaceIdFromType(type) ?? '';
  const listing = getMarketplaceListing(id);
  const { entryUrl, failed: bundleFailed } = useSdkBundle(assistMode ? '' : id);
  const { runtimeUrl, failed: runtimeFailed } = useSdkRuntime();
  const failed = bundleFailed || runtimeFailed;

  const netFetch = useMemo(() => listing?.capabilities['net.fetch'] ?? [], [listing]);
  const sensorsRead = useMemo(() => listing?.capabilities['sensors.read'] ?? [], [listing]);
  const mediaImport = useMemo(() => listing?.capabilities.mediaImport ?? [], [listing]);
  const appData = !!listing?.capabilities.appData;
  const audio = !!listing?.capabilities.audio;
  const supportAssist = !!listing?.capabilities['support.assist'];
  // One product-telemetry page view per open; the service drops it when the user opted out.
  useEffect(() => {
    if (!assistMode && id) postService<unknown>(`/apps-api/page-opened/${encodeURIComponent(id)}`, {}).catch(() => {});
  }, [assistMode, id]);
  // Dev-tools builds also report how long the page stayed open, on unmount or app change.
  useEffect(() => {
    if (assistMode || !DEV_TOOLS || !id) return;
    const openedAt = performance.now();
    return () => {
      postService<unknown>(`/apps-api/page-closed/${encodeURIComponent(id)}`, { durationMs: Math.round(performance.now() - openedAt) }).catch(() => {});
    };
  }, [assistMode, id]);
  const { push } = useToastSafe();
  const dispatchAllow = listing?.capabilities.dispatch;
  const onDispatch = useMemo(
    () => createAppDispatch({
      appId: id,
      allowed: dispatchAllow ?? [],
      onSupportBundleFailed: () => push({ title: t('settings.diagnostics.supportBundleFailed') }),
    }),
    [id, dispatchAllow, push, t],
  );

  if (assistMode) {
    return (
      <div className={styles.empty} data-testid="assist-sdk-placeholder">
        {t('assist.dashboard.sdkAppDisabled', { name: listing?.name ?? id })}
      </div>
    );
  }

  if (!listing) return null;

  return (
    <div style={{ display: 'flex', flex: 1, minWidth: 0, minHeight: 0, width: '100%', height: '100%' }}>
      {failed ? (
        <div className={styles.empty}>{t('marketplace.failedToLoad', { name: listing.name })}</div>
      ) : !entryUrl || !runtimeUrl ? (
        <div className={styles.empty}>{t('marketplace.loading', { name: listing.name })}</div>
      ) : (
        <SandboxedWidget
          runtimeUrl={runtimeUrl}
          entryUrl={entryUrl}
          widgetId={id}
          instanceId={`${id}:page`}
          // eslint-disable-next-line i18next/no-literal-string -- render surface id
          surface="page"
          settings={{}}
          netFetch={netFetch}
          sensorsRead={sensorsRead}
          mediaImport={mediaImport}
          appData={appData}
          audio={audio}
          supportAssist={supportAssist}
          // eslint-disable-next-line i18next/no-literal-string -- render surface id
          displayShape="rect"
          // eslint-disable-next-line i18next/no-literal-string -- render surface id
          displayInput="pointer"
          onDispatch={onDispatch}
        />
      )}
    </div>
  );
}
