import type { CSSProperties } from 'react';
import { useUiSettings } from '../../../hooks/useUiSettings';
import { DEFAULT_ACCENT } from '../../../lib/settings';
import { PanelCatalogCell } from '../../../panel/dnd/PanelDragCells';
import { sizeToSpan } from '../../../panel/engine/grid';
import { buildEmbeddedPanelThemeVars, useDocumentResolvedThemeMode } from '../../../panel/theme/panelTheme';
import type { PanelWidgetSize } from '../../../panel/types';
import { typeForMarketplace } from '../../../widgets/marketplaceRegistry';
import panelStyles from '../../../panel/PanelApp.module.scss';

const CELL = 88;
const GAP = 8;
const SURFACE = 'desktop';

/** The real sandboxed widget at one size, drawn through the same cell the add-widget picker uses. */
export function WingmanWidgetPreview({ appId, size, label }: { appId: string; size: PanelWidgetSize; label: string }) {
  const { settings } = useUiSettings();
  const mode = useDocumentResolvedThemeMode(true);
  const span = sizeToSpan(size);
  const style = {
    ...buildEmbeddedPanelThemeVars(settings.accentColor || DEFAULT_ACCENT, mode),
    '--panel-columns': span.cols,
    '--panel-cell-size': `${CELL}px`,
    '--panel-row-size': `${CELL}px`,
    '--panel-content-scale': `${CELL}px`,
    '--panel-scale': 1,
    '--panel-gap': `${GAP}px`,
    '--panel-card-bg-opacity': '100%',
    width: span.cols * CELL + (span.cols - 1) * GAP,
  } as CSSProperties;
  return (
    <div className="panel-root" data-surface={SURFACE} data-theme={mode} style={style}>
      <div className={panelStyles.grid}>
        <PanelCatalogCell
          widget={{ id: `preview:${appId}`, type: typeForMarketplace(appId), size, col: 0, row: 0 }}
          surface={SURFACE}
          label={label}
          showLabel={false}
        />
      </div>
    </div>
  );
}
