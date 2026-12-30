// Iframe-hosted entrypoint for /panel?simulator=1. Mirrors the shape of
// PanelEmbeddedContent (dashboard) but feeds layout + theme + selection
// from the parent via postMessage instead of usePanelLayout/usePanelTheme.

import { ErrorBoundary } from '../../components/common/ErrorBoundary/ErrorBoundary';
import { PanelContent } from '../PanelApp';
import { useTranslation } from '../../lib/i18n';
import { useSimulatorLayoutState } from './useSimulatorLayoutState';
import { PanelDisplayBoundProvider } from '../widgets/common/PanelDisplayBoundContext';

export function PanelSimulatorContent() {
  const { t } = useTranslation();
  const sim = useSimulatorLayoutState();
  if (!sim.ready || !sim.theme) return null;
  // Hardware brightness never dims the preview; only screen-off blanks it.
  const dimOpacity = sim.screenOn ? 0 : 1;
  return (
    <ErrorBoundary
      // eslint-disable-next-line i18next/no-literal-string -- crash-boundary diagnostic id
      label="PanelSimulator"
    >
      {sim.showPanel ? (
        <PanelDisplayBoundProvider value={sim.displayBound ?? true}>
        <PanelContent
          surface={sim.surface}
          simulatorServedOffHost={sim.servedOffHost}
          deviceId={sim.deviceId ?? undefined}
          deviceTouch={sim.deviceTouch}
          deviceDpi={sim.dpi}
          shortSideSlots={sim.shortSideSlots}
          exactGrid={sim.exactGrid}
          transposedTile={sim.transposedTile}
          chromeGrid={sim.chromeGrid}
          simulatorPreviewScale={sim.previewScale}
          displayBound={sim.displayBound}
          genericDisplayOverride={sim.genericDisplay}
          layoutState={sim.layoutState}
          simulator
          hoverResize
          simulatorTheme={sim.theme}
          simulatorThemeMode={sim.themeMode}
          simulatorSelectedWidgetId={sim.selectedWidgetId}
          simulatorFlashSignal={sim.flashSignal}
          onSimulatorWidgetClicked={sim.onWidgetClicked}
          onSimulatorBackgroundClicked={sim.onBackgroundClicked}
          onSimulatorBackgroundMenu={sim.onBackgroundMenu}
          onSimulatorBackgroundCovered={sim.onBackgroundCovered}
          onSimulatorPlaylistShown={sim.onPlaylistShown}
        />
        </PanelDisplayBoundProvider>
      ) : (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            color: 'rgba(255, 255, 255, 0.66)',
            background: '#1a1a1a',
            fontFamily: 'system-ui, sans-serif',
            fontSize: 32,
            textAlign: 'center',
            padding: 40,
          }}
        >
          {/* eslint-disable-next-line i18next/no-literal-string -- decorative emoji glyph */}
          <div style={{ fontSize: 48 }}>🖥️</div>
          <div>{t('panel.simulator.panelHidden')}</div>
          <div style={{ fontSize: 20, color: 'rgba(255, 255, 255, 0.4)' }}>{t('panel.simulator.desktopVisible')}</div>
        </div>
      )}
      {dimOpacity > 0 && (
        <div
          aria-hidden
          style={{
            position: 'fixed',
            inset: 0,
            background: '#000',
            opacity: dimOpacity,
            transition: 'opacity 120ms linear',
            pointerEvents: 'none',
            zIndex: 9999,
          }}
        />
      )}
    </ErrorBoundary>
  );
}
