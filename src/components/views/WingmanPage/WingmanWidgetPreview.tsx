import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useUiSettings } from '../../../hooks/useUiSettings';
import { DEFAULT_ACCENT } from '../../../lib/settings';
import { PanelCatalogCell } from '../../../panel/dnd/PanelDragCells';
import { sizeToSpan } from '../../../panel/engine/grid';
import { buildEmbeddedPanelThemeVars, useDocumentResolvedThemeMode } from '../../../panel/theme/panelTheme';
import type { PanelWidgetSize } from '../../../panel/types';
import { getMarketplaceListing, subscribeMarketplaceRegistry, typeForMarketplace } from '../../../widgets/marketplaceRegistry';
import panelStyles from '../../../panel/PanelApp.module.scss';

const CELL = 88;
const GAP = 8;
const SURFACE = 'desktop';

function useOnScreen(ref: React.RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => setVisible(entries.some(e => e.isIntersecting)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return visible;
}

function useFitScale(ref: React.RefObject<HTMLElement | null>, natural: number): number {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => { if (el.clientWidth > 0) setScale(Math.min(1, el.clientWidth / natural)); };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, natural]);
  return scale;
}

/** The real sandboxed widget at one size, drawn through the cell the add-widget picker uses; it runs only while on screen. */
export function WingmanWidgetPreview({ appId, size, label }: { appId: string; size: PanelWidgetSize; label: string }) {
  const { settings } = useUiSettings();
  const mode = useDocumentResolvedThemeMode(true);
  const listing = useSyncExternalStore(subscribeMarketplaceRegistry, () => getMarketplaceListing(appId));
  const hostRef = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(hostRef);
  const span = sizeToSpan(size);
  const width = span.cols * CELL + (span.cols - 1) * GAP;
  const height = span.rows * CELL + (span.rows - 1) * GAP;
  const scale = useFitScale(hostRef, width);
  const style = {
    ...buildEmbeddedPanelThemeVars(settings.accentColor || DEFAULT_ACCENT, mode),
    '--panel-columns': span.cols,
    '--panel-cell-size': `${CELL}px`,
    '--panel-row-size': `${CELL}px`,
    '--panel-content-scale': `${CELL}px`,
    '--panel-scale': 1,
    '--panel-gap': `${GAP}px`,
    '--panel-card-bg-opacity': '100%',
    width,
    height,
    transform: `scale(${scale})`,
    transformOrigin: 'top left',
  } as CSSProperties;
  return (
    <div ref={hostRef} style={{ width: '100%', height: height * scale }}>
      {onScreen && listing && (
        <div className="panel-root" data-surface={SURFACE} data-theme={mode} style={style} key={listing.version}>
          <div className={panelStyles.grid}>
            <PanelCatalogCell
              widget={{ id: `preview:${appId}`, type: typeForMarketplace(appId), size, col: 0, row: 0 }}
              surface={SURFACE}
              label={label}
              showLabel={false}
            />
          </div>
        </div>
      )}
    </div>
  );
}
