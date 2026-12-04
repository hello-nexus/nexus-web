import { useEffect, useMemo, useReducer, useState } from 'react';
import { useTranslation } from '../../../lib/i18n';
import type { WidgetProps } from '../types';
import { SdkMarketplaceWidget } from './SdkMarketplaceWidget';
import { awaitsAppConsent } from '../../../widgets/origin';
import { ConsentPlaceholder, OffAppPlaceholder } from './AppPlaceholders';
import {
  getMarketplaceListing,
  getOffApp,
  hasMarketplaceLoadedOnce,
  loadMarketplaceApps,
  marketplaceIdFromType,
  subscribeMarketplaceRegistry,
} from '../../../widgets/marketplaceRegistry';
import styles from './MarketplaceWidget.module.scss';

/**
 * Panel-engine entrypoint for marketplace widgets. Every marketplace widget is
 * an SDK (sandboxed remote-component) widget; this bridges the panel layout's
 * `WidgetProps` to the SDK host.
 */
export function MarketplaceWidget({ widget, sandboxSurface, surface, deviceTouch, onEnterImmersive }: WidgetProps & { sandboxSurface?: 'cell' | 'immersive' }) {
  const { t } = useTranslation();
  const id = marketplaceIdFromType(widget.type) ?? '';
  const [listing, setListing] = useState(() => (id ? getMarketplaceListing(id) : undefined));
  // The off list changes without the listing changing, so the registry signal alone must re-render.
  const [, refresh] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    if (!getMarketplaceListing(id)) {
      void loadMarketplaceApps().then(() => {
        if (!cancelled) setListing(getMarketplaceListing(id));
      });
    }
    const unsub = subscribeMarketplaceRegistry(() => {
      if (cancelled) return;
      setListing(getMarketplaceListing(id));
      refresh();
    });
    return () => { cancelled = true; unsub(); };
  }, [id]);

  if (!listing) {
    const off = id ? getOffApp(id) : undefined;
    if (off) return <OffAppPlaceholder off={off} />;
    // The registry has answered and does not list the app: keep the cell, say so.
    // eslint-disable-next-line i18next/no-literal-string -- off reason code, not UI text
    if (id && hasMarketplaceLoadedOnce()) return <OffAppPlaceholder off={{ id, name: id, version: '', source: '', reason: 'missing' }} />;
    return <div className={styles.empty}>{id ? t('marketplace.loading', { name: id }) : t('marketplace.missingId')}</div>;
  }

  if (awaitsAppConsent(listing)) return <ConsentPlaceholder listing={listing} />;

  return (
    <SdkMarketplaceWidget
      listing={listing}
      size={widget.size}
      instanceId={widget.id}
      sandboxSurface={sandboxSurface}
      surface={surface}
      deviceTouch={deviceTouch}
      onEnterImmersive={onEnterImmersive}
    />
  );
}

/** Touch facet for immersive-allowlisted SDK apps: the same widget rendered
 *  fullscreen by PanelImmersiveOverlay, on its own 'immersive' worker so the
 *  overlay's unmount disposes only that worker, never the tile's. It fills the
 *  overlay edge to edge, without the host's padded immersive-cell wrapper: the
 *  sandbox already lays out from the box it's given, so the app draws its own
 *  margins rather than the host imposing them from outside. */
export function MarketplaceTouch(props: WidgetProps) {
  const widget = useMemo(() => ({ ...props.widget, size: '4x4' as const }), [props.widget]);
  return (
    <div className={styles.fullBleed}>
      {/* eslint-disable-next-line i18next/no-literal-string -- render surface id */}
      <MarketplaceWidget {...props} widget={widget} sandboxSurface="immersive" />
    </div>
  );
}
