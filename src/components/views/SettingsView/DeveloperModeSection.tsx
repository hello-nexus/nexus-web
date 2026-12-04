import { useCallback, useEffect, useReducer, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SettingToggle } from '../../common/SettingRow/SettingRow';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { Notice, NoticeSecondary } from '../../common/Notice/Notice';
import { useToastSafe } from '../../common/Toast/Toast';
import {
  dismissMovedNotice, fetchDeveloperMode, setDeveloperMode, type AppSourceStatus,
} from '../../../api/appSources';
import { APPS_CHANGED_TOPIC } from '../../../api/store';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { useTranslation } from '../../../lib/i18n';
import { pluralKey } from '../../../lib/pluralKey';
import {
  getMarketplaceListing, getOffApp, getRefusedApps, reloadMarketplaceApps, subscribeMarketplaceRegistry,
} from '../../../widgets/marketplaceRegistry';

export function DeveloperModeSection({ serviceOnline }: { serviceOnline: boolean }) {
  const { t, language } = useTranslation();
  const { push } = useToastSafe();
  const [status, setStatus] = useState<AppSourceStatus | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribeMarketplaceRegistry(rerender), []);
  const refused = getRefusedApps();

  const refresh = useCallback(() => {
    fetchDeveloperMode().then(s => { if (s) setStatus(s); }).catch(() => {});
  }, []);
  useEffect(() => { if (serviceOnline) refresh(); }, [serviceOnline, refresh]);
  useTopicCallback(APPS_CHANGED_TOPIC, serviceOnline, refresh);

  const apply = useCallback(async (enabled: boolean) => {
    const next = await setDeveloperMode(enabled).catch(() => null);
    if (!next) {
      push({ title: t('settings.developerMode.failed') });
      return;
    }
    setStatus(next);
    void reloadMarketplaceApps();
  }, [push, t]);

  const dismiss = useCallback(() => {
    setStatus(s => (s ? { ...s, showMovedNotice: false } : s));
    dismissMovedNotice().then(next => { if (next) setStatus(next); }).catch(() => {});
  }, []);

  if (!status) return null;

  return (
    <SettingsSection title={t('settings.developerMode.title')}>
      {status.showMovedNotice && (
        <Notice
          tone="warning"
          role="status"
          onDismiss={dismiss}
          dismissLabel={t('dashboard.banner.dismiss')}
        >
          {t(pluralKey('settings.developerMode.movedNotice', language, status.movedCount), { count: status.movedCount })}
          {status.moved.length > 0 && (
            <>
              <br />
              <NoticeSecondary>{new Intl.ListFormat(language, { type: 'unit' }).format(status.moved.map(app => app.name))}</NoticeSecondary>
            </>
          )}
        </Notice>
      )}
      <SettingToggle
        label={t('settings.developerMode.label')}
        icon={<FlaskConical />}
        iconLeading="subtle"
        description={t('settings.developerMode.description')}
        checked={status.developerMode}
        disabled={!serviceOnline}
        onChange={checked => { if (checked) setConfirmOpen(true); else void apply(false); }}
      />
      {refused.map(entry => (
        <Notice key={`${entry.id}@${entry.version}`} tone="info" role="status">
          {t('settings.developerMode.refused', {
            name: entry.name,
            owner: getMarketplaceListing(entry.id)?.name ?? getOffApp(entry.id)?.name ?? entry.id,
          })}
        </Notice>
      ))}
      <ConfirmModal
        open={confirmOpen}
        title={t('settings.developerMode.confirmTitle')}
        message={t('settings.developerMode.confirmMessage')}
        size="wide"
        destructive={false}
        confirmLabel={t('settings.developerMode.confirmAction')}
        onConfirm={() => { setConfirmOpen(false); void apply(true); }}
        onCancel={() => setConfirmOpen(false)}
      />
    </SettingsSection>
  );
}
