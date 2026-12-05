import { useEffect, useReducer, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { useToastSafe } from '../../common/Toast/Toast';
import { revokeInputGrant } from '../../../api/appSources';
import { useTranslation } from '../../../lib/i18n';
import { safeAppName } from '../../../sandbox/AppConfirmHost';
import { getAllMarketplaceListings, reloadMarketplaceApps, subscribeMarketplaceRegistry } from '../../../widgets/marketplaceRegistry';

/** The local apps the user allowed to press keys and type text without asking each time, each with a way to take that back. Absent while there are none. */
export function InputGrantsSection() {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => subscribeMarketplaceRegistry(rerender), []);
  const granted = getAllMarketplaceListings().filter((l) => l.inputGranted);

  if (granted.length === 0) return null;

  const revoke = async (id: string) => {
    setBusy(id);
    const done = await revokeInputGrant(id).catch(() => null);
    if (!done || done.error) {
      push({ title: t('settings.inputGrants.failed') });
      setBusy(null);
      return;
    }
    void reloadMarketplaceApps();
  };

  return (
    <SettingsSection title={t('settings.inputGrants.title')} description={t('settings.inputGrants.description')}>
      {granted.map((listing) => (
        <SettingRow key={listing.id} label={safeAppName(listing.name) || listing.id} description={listing.id}>
          <Button size="sm" tone="ghost" icon={<Undo2 size={14} aria-hidden />} disabled={busy === listing.id} onClick={() => { void revoke(listing.id); }}>
            {t('wingman.widgets.revoke')}
          </Button>
        </SettingRow>
      ))}
    </SettingsSection>
  );
}
