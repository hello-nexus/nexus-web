import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Notice } from '../../components/common/Notice/Notice';
import { useTranslation } from '../../lib/i18n';
import { isStaleChunkMessage } from '../../lib/staleChunkRecovery';
import { reportAppError } from '../../telemetry/appErrorReporting';
import { SdkAppIdContext } from '../appIdContext';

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
  static contextType = SdkAppIdContext;
  declare context: React.ContextType<typeof SdkAppIdContext>;

  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (!isChunkLoadError(error)) return;
    console.error('[sdk:support-assist] chunk load failed', error, info.componentStack);
    reportAppError(this.context ?? 'support-assist', 'boundary', error);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (!isChunkLoadError(error)) throw error;
    return <UnavailableNotice />;
  }
}
