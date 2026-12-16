import { useCallback, useState } from 'react';
import { Eye } from 'lucide-react';
import { Button } from '../components/common/Button/Button';
import { useTranslation } from '../lib/i18n';
import { getAssistContext, getAssistTransport } from '../api/assistTransport';
import styles from './AssistBanner.module.scss';

export function AssistBanner() {
  const { t } = useTranslation();
  const context = getAssistContext();
  const transport = getAssistTransport();
  const [ending, setEnding] = useState(false);

  const handleEndSession = useCallback(async () => {
    if (ending) return;
    setEnding(true);
    try {
      if (context?.onEndSession) {
        await context.onEndSession();
      } else if (transport) {
        await transport.endSession('rep_end');
      }
    } finally {
      setEnding(false);
    }
  }, [context, ending, transport]);

  if (!context || !transport) return null;

  const pcModel = [context.reportedManufacturer, context.reportedModel]
    .filter((part) => part && part.trim().length > 0)
    .join(' ');
  const brandLabel = context.brandName || context.brandId;

  return (
    <div className={styles.banner} role="region" aria-label={t('assist.dashboard.bannerAriaLabel')} data-testid="assist-banner">
      <div className={styles.info}>
        <span className={styles.modeBadge} data-testid="assist-view-only-badge">
          <Eye size={13} aria-hidden />
          {t('assist.dashboard.viewOnlyBadge')}
        </span>
        <span className={styles.brandModel} data-testid="assist-pc-brand-model">
          {pcModel ? `${brandLabel}: ${pcModel}` : brandLabel}
        </span>
        <span className={styles.proof} data-testid="assist-pc-proof">
          {t('assist.dashboard.pcProofSelfReported')}
        </span>
      </div>
      <div className={styles.actions}>
        <Button
          type="button"
          tone="danger"
          size="sm"
          loading={ending}
          allowInReadOnly
          onClick={() => void handleEndSession()}
        >
          {t('assist.console.endSessionButton')}
        </Button>
      </div>
    </div>
  );
}
