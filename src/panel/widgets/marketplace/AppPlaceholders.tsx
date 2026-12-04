// What a cell shows in place of an app that is not running. The placement stays in the layout
// untouched; only the content is a stand-in, so turning Developer mode on or approving the app
// brings it straight back.

import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from '../../../lib/i18n';
import { Button } from '../../../components/common/Button/Button';
import { ConfirmModal } from '../../../components/common/ConfirmModal/ConfirmModal';
import { useToastSafe } from '../../../components/common/Toast/Toast';
import { capabilityLabel } from '../../../components/views/StorePage/capabilityLabels';
import { approveAppConsent } from '../../../api/appSources';
import { reloadMarketplaceApps } from '../../../widgets/marketplaceRegistry';
import type { DevError } from '../../../sandbox/devErrors';
import type { AppInstalledListing, AppOffEntry } from '../../../widgets/types';
import styles from './MarketplaceWidget.module.scss';

const OFF_REASON_KEYS: Record<string, string> = {
  id_collision: 'marketplace.off.idCollision',
  missing: 'marketplace.off.unavailable',
};

export function OffAppPlaceholder({ off }: { off: AppOffEntry }) {
  const { t } = useTranslation();
  return (
    <div className={styles.placeholder}>
      <span className={styles.placeholderName}>{off.name}</span>
      <span>{t(OFF_REASON_KEYS[off.reason] ?? 'marketplace.off.developerMode')}</span>
    </div>
  );
}

/** The message comes from the app's own code, so it renders as a text node only. */
export function DevErrorOverlay({ name, error }: { name: string; error: DevError }) {
  const { t } = useTranslation();
  return (
    <div className={styles.placeholder} role="alert">
      <span className={styles.placeholderName}>{t('marketplace.devError.title', { name })}</span>
      <span className={styles.errorText}>{error.message}</span>
      {error.line !== null && <span>{t('marketplace.devError.line', { line: error.line })}</span>}
    </div>
  );
}

export function ProtocolMismatchPlaceholder({ name, declared, host }: { name: string; declared: number; host: number }) {
  const { t } = useTranslation();
  return (
    <div className={styles.placeholder} role="alert">
      <span className={styles.placeholderName}>{name}</span>
      <span>{t('marketplace.protocolMismatch', { declared, host })}</span>
    </div>
  );
}

export function ConsentPlaceholder({ listing }: { listing: AppInstalledListing }) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const requested = useMemo(() => listing.requestedCapabilities ?? [], [listing.requestedCapabilities]);

  const approve = useCallback(async () => {
    setBusy(true);
    const res = await approveAppConsent(listing.id, requested).catch(() => null);
    setBusy(false);
    setOpen(false);
    if (!res || res.error) {
      push({ title: t('marketplace.consent.failed', { name: listing.name }) });
      return;
    }
    void reloadMarketplaceApps();
  }, [listing.id, listing.name, requested, push, t]);

  return (
    <div className={styles.placeholder}>
      <span className={styles.placeholderName}>{listing.name}</span>
      <span>{t('marketplace.consent.needsApproval')}</span>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>{t('marketplace.consent.approve')}</Button>
      <ConfirmModal
        open={open}
        title={t('marketplace.consent.title', { name: listing.name })}
        message={t(requested.length > 0 ? 'marketplace.consent.message' : 'marketplace.consent.messageNone', { name: listing.name })}
        bullets={requested.map(grant => capabilityLabel(grant, t))}
        size="wide"
        destructive={false}
        confirmLabel={t('marketplace.consent.approve')}
        confirmDisabled={busy}
        onConfirm={() => { void approve(); }}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
