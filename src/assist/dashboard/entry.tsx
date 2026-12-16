// Separate Vite entry for the Nexus dashboard in view-only Remote Assist mode.
// Built exclusively by vite.assistDashboard.config.ts (never part of the
// service-embedded dashboard bundle, the phone panel, or the console bootstrap).
//
// Exports mount(container, transport, context) which installs the sealed
// AssistDashboardTransport BEFORE rendering React so every service call and
// multiplex WebSocket subscription routes exclusively through the transport.

import '../../lib/polyfills';
import { createRoot } from 'react-dom/client';
import { Dashboard } from '../../app/Dashboard';
import { ContextMenuManager } from '../../components/common/ContextMenu/ContextMenuManager';
import { I18nProvider } from '../../lib/i18n';
import { ReadOnlyProvider } from '../../lib/readOnlyContext';
import { applyAccentColor, applyBackgroundMode, applyThemeMode, loadSettings } from '../../lib/settings';
import { installAssistTransport } from '../../api/assistTransport';
import type { AssistDashboardTransport } from '../console/supportRestClient';
import type {
  AssistDashboardContext,
  AssistDashboardMountHandle,
} from '../console/assistDashboardLoader';
import '../../styles/variables.scss';
import '../../styles/global.scss';

export function mount(
  container: HTMLElement,
  transport: AssistDashboardTransport,
  context: AssistDashboardContext,
): AssistDashboardMountHandle {
  // Install the sealed transport synchronously BEFORE React mounts so no
  // initial render or effect can ever attempt a direct localhost/network call.
  const uninstallTransport = installAssistTransport(transport, context);

  try {
    const { general } = loadSettings();
    applyThemeMode(general.themeMode);
    applyAccentColor(general.accentColor);
    applyBackgroundMode(general.backgroundMode);
  } catch {
    // Best-effort theme initialization in restricted/cookieless console contexts.
  }

  // Capture-phase contextmenu guard on the assist dashboard root so no
  // component-local right-click menu can open in Phase 1 view-only mode.
  const onContextMenuCapture = (e: Event) => {
    if (!transport.getGrantState().granted) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  let root: ReturnType<typeof createRoot>;
  try {
    container.addEventListener('contextmenu', onContextMenuCapture, true);
    root = createRoot(container);
    root.render(
      <I18nProvider>
        <ReadOnlyProvider value={!transport.getGrantState().granted}>
          <ContextMenuManager />
          <Dashboard />
        </ReadOnlyProvider>
      </I18nProvider>,
    );
  } catch (err) {
    try {
      container?.removeEventListener?.('contextmenu', onContextMenuCapture, true);
    } catch {
      // Ignore cleanup errors on invalid containers.
    }
    uninstallTransport();
    throw err;
  }

  let unmounted = false;
  return {
    unmount(): void {
      if (unmounted) return;
      unmounted = true;
      container.removeEventListener('contextmenu', onContextMenuCapture, true);
      root.unmount();
      uninstallTransport();
    },
  };
}
