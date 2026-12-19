import { Component, type ReactNode } from 'react';
import { Notice } from '../../components/common/Notice/Notice';
import { useTranslation } from '../../lib/i18n';

function UnavailableNotice() {
  const { t } = useTranslation();
  return <Notice tone="warning">{t('assist.error.unavailable')}</Notice>;
}

/** Contains a failed lazy chunk load of the Remote Assist host to that element, so the rest of the app widget keeps rendering. */
export class SupportAssistChunkBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    return this.state.failed ? <UnavailableNotice /> : this.props.children;
  }
}
