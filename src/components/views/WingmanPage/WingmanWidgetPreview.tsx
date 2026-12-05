import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useUiSettings } from '../../../hooks/useUiSettings';
import { DEFAULT_ACCENT } from '../../../lib/settings';
import { PanelCatalogCell } from '../../../panel/dnd/PanelDragCells';
import { sizeToSpan } from '../../../panel/engine/grid';
import { PREVIEW_CELL_PX, PREVIEW_GAP_PX, previewFit } from '../../../panel/widgets/common/widgetPreviewFit';
import { buildEmbeddedPanelThemeVars, useDocumentResolvedThemeMode } from '../../../panel/theme/panelTheme';
import type { PanelWidgetSize } from '../../../panel/types';
import { getMarketplaceListing, subscribeMarketplaceRegistry, typeForMarketplace } from '../../../widgets/marketplaceRegistry';
import panelStyles from '../../../panel/PanelApp.module.scss';

const CELL = PREVIEW_CELL_PX;
const GAP = PREVIEW_GAP_PX;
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

function useFitScale(ref: React.RefObject<HTMLElement | null>, natural: number, naturalHeight: number, maxHeight: number): number {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => { if (el.clientWidth > 0) setScale(Math.min(1, el.clientWidth / natural, maxHeight / naturalHeight)); };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, natural, naturalHeight, maxHeight]);
  return scale;
}

interface WingmanWidgetPreviewProps {
  appId: string;
  size: PanelWidgetSize;
  label: string;
  /** The tile never draws taller than this; a taller size shrinks to fit. */
  maxHeight?: number;
  /** What the user has approved for this widget. A widget that asked for data on mount stays empty until it runs again, so a change restarts this widget's worker and no other. */
  grantsKey?: string;
}

/** The real sandboxed widget at one size, run detached from any placement (live data, working controls); it runs only while on screen. A rewritten widget carries a new version or hash, which restarts its worker. */
export function WingmanWidgetPreview({ appId, size, label, maxHeight = Infinity, grantsKey = '' }: WingmanWidgetPreviewProps) {
  const { settings } = useUiSettings();
  const mode = useDocumentResolvedThemeMode(true);
  const listing = useSyncExternalStore(subscribeMarketplaceRegistry, () => getMarketplaceListing(appId));
  const hostRef = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(hostRef);
  const span = sizeToSpan(size);
  // The widget edit view of a panel page sizes its preview by grid size; this is the same box.
  const { width, height } = previewFit(span.cols, span.rows);
  const scale = useFitScale(hostRef, width, height, maxHeight);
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
    <div ref={hostRef} style={{ width: '100%', height: height * scale, display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: width * scale, height: height * scale }}>
        {onScreen && listing && (
          <div className="panel-root" data-surface={SURFACE} data-theme={mode} style={style}>
            <div className={panelStyles.grid}>
              <PanelCatalogCell
                detached
                widget={{ id: `preview:${appId}:${grantsKey}`, type: typeForMarketplace(appId), size, col: 0, row: 0 }}
                surface={SURFACE}
                label={label}
                showLabel={false}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
