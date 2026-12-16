// Separate Vite entry for the Nexus dashboard in Remote Assist mode.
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
import { installAssistTransport } from '../../api/assistTransport';
import { installAssistUrlBridge } from '../../api/assistUrlBridge';
import { startRepUiMirror } from '../../app/assistUiMirror';
import type { AssistDashboardTransport } from '../console/supportStreamClient';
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
  // Installed synchronously BEFORE React mounts so no initial render or effect
  // can attempt a direct localhost/network call or read the rep's own storage.
  const uninstallTransport = installAssistTransport(transport, context);
  const stopMirror = startRepUiMirror(transport);
  const uninstallBridge = installAssistUrlBridge(transport);
  const teardown = () => {
    uninstallBridge();
    stopMirror();
    uninstallTransport();
  };

  let root: ReturnType<typeof createRoot>;
  try {
    root = createRoot(container);
    root.render(
      <I18nProvider>
        <ContextMenuManager />
        <Dashboard />
      </I18nProvider>,
    );
  } catch (err) {
    teardown();
    throw err;
  }

  let unmounted = false;
  return {
    unmount(): void {
      if (unmounted) return;
      unmounted = true;
      root.unmount();
      teardown();
    },
  };
}
