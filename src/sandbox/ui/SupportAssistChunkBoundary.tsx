import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Notice } from '../../components/common/Notice/Notice';
import { useTranslation } from '../../lib/i18n';
import { isStaleChunkMessage } from '../../lib/staleChunkRecovery';
import { reportError } from '../../telemetry/errorReporting';

function UnavailableNotice() {
  const { t } = useTranslation();
  return <Notice tone="warning">{t('assist.error.unavailable')}</Notice>;
}

function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && isStaleChunkMessage(error.message);
}

/** Contains a failed lazy chunk load of the Remote Assist host to that element; every other error is rethrown to the parent boundary. */
export class SupportAssistChunkBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (!isChunkLoadError(error)) return;
    console.error('[sdk:support-assist] chunk load failed', error, info.componentStack);
    // A host render report goes through stale-chunk recovery, which reloads onto the new build after an update.
    reportError(error, 'render', 'support-assist');
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (!isChunkLoadError(error)) throw error;
    return <UnavailableNotice />;
  }
}
