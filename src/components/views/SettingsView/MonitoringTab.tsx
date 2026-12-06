import { useEffect, useMemo, useState } from 'react';
import { Activity, BatteryCharging, Database, HardDrive, Stethoscope, Zap } from 'lucide-react';
import { Badge } from '../../common/Badge/Badge';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SettingSelect, SettingToggle } from '../../common/SettingRow/SettingRow';
import { MonitoringEventsSettings } from '../../../panel/widgets/monitoring/page/MonitoringEventsSettings';
import { DiagnosticsNotificationsSection, DiagnosticsResetSection } from './DiagnosticsSettingsSections';
import { SmartPollSection } from './SmartPollSection';
import { RamTemperatureSection } from './RamTemperatureSection';
import { PerfOverlaySection } from './PerfOverlaySection';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { fetchHistoryStorage, HISTORY_RETENTION_DAYS, type HistoryStorageChoice } from '../../../api/historyStorage';
import { formatBytes } from '../DiagnosticsView/diagnosticsHelpers';
import { useUiSettings } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import type { NexusSettings } from '../../../lib/settings';
import styles from './SettingsView.module.scss';

export interface MonitoringTabProps {
  settings: NexusSettings;
  updateGeneral: (patch: Partial<NexusSettings['general']>) => void;
  serviceOnline: boolean;
  platform?: string;
  onOpenDevices?: () => void;
}

const PERIOD_KEYS: Record<number, string> = {
  7: 'settings.historyRetention.period.7d',
  30: 'settings.historyRetention.period.30d',
  90: 'settings.historyRetention.period.90d',
  182: 'settings.historyRetention.period.6m',
  365: 'settings.historyRetention.period.1y',
};

export function MonitoringTab({ settings, updateGeneral, serviceOnline, platform = '', onOpenDevices }: MonitoringTabProps) {
  const { t } = useTranslation();
  const { settings: ui, update } = useUiSettings();
  const [storageChoices, setStorageChoices] = useState<HistoryStorageChoice[]>([]);
  const [retentionSupported, setRetentionSupported] = useState(true);
  const [pendingRetention, setPendingRetention] = useState<number | null>(null);

  // Sizes are a hint only; a 404 means the service predates the route, so the retention row is hidden.
  useEffect(() => {
    if (!serviceOnline) return;
    let cancelled = false;
    void fetchHistoryStorage()
      .then(res => {
        if (cancelled) return;
        if (res.kind === 'unsupported') setRetentionSupported(false);
        else if (res.kind === 'ok') setStorageChoices(res.data.choices);
      })
      .catch(() => { /* any other failure leaves the row without sizes */ });
    return () => { cancelled = true; };
  }, [serviceOnline]);

  const onRetentionChange = (v: string) => {
    const days = Number(v);
    if (days < ui.historyRetentionDays) setPendingRetention(days);
    else update({ historyRetentionDays: days });
  };

  const retentionOptions = useMemo(() => HISTORY_RETENTION_DAYS.map(days => {
    const period = t(PERIOD_KEYS[days]);
    const bytes = storageChoices.find(c => c.days === days)?.estimatedBytes;
    const label = bytes === undefined ? period : t('settings.historyRetention.option', { period, size: formatBytes(bytes, ui.numberFormat) });
    return { value: String(days), label };
  }), [t, storageChoices, ui.numberFormat]);

  return (
    <div className={styles.tabPanel}>
      <SettingsSection title={t('settings.features.title')}>
        <SettingToggle
          label={t('settings.features.monitoring.label')}
          labelSuffix={<Badge label={t('settings.features.master')} color="var(--accent)" />}
          description={t('settings.features.monitoring.description')}
          icon={<Activity />}
          iconLeading="subtle"
          anchorId="set-feature-monitoring"
          checked={settings.general.featureMonitoringEnabled}
          onChange={checked => updateGeneral({ featureMonitoringEnabled: checked })}
        />
        <SettingToggle
          label={t('settings.features.diagnostics.label')}
          labelSuffix={<Badge label={t('settings.features.master')} color="var(--accent)" />}
          description={t('settings.features.diagnostics.description')}
          icon={<Stethoscope />}
          iconLeading="subtle"
          anchorId="set-feature-diagnostics"
          checked={settings.general.featureDiagnosticsEnabled}
          onChange={checked => updateGeneral({ featureDiagnosticsEnabled: checked })}
        />
      </SettingsSection>

      <SettingsSection title={t('settings.hardwareSensors.title')}>
        <SettingToggle
          label={t('settings.powerMonitors.label')}
          description={t('settings.powerMonitors.description')}
          icon={<Zap />}
          iconLeading="subtle"
          anchorId="set-power-monitors"
          checked={ui.powerMonitorsEnabled}
          onChange={v => update({ powerMonitorsEnabled: v })}
          disabled={!serviceOnline}
        />
        {platform === 'windows' && (
        <SettingToggle
          label={t('settings.peripheralBatteries.label')}
          description={t('settings.peripheralBatteries.description')}
          icon={<BatteryCharging />}
          iconLeading="subtle"
          anchorId="set-peripheral-batteries"
          checked={ui.peripheralBatteries}
          onChange={v => update({ peripheralBatteries: v })}
          disabled={!serviceOnline}
        />
        )}
      </SettingsSection>

      <PerfOverlaySection serviceOnline={serviceOnline} platform={platform} />

      <MonitoringEventsSettings />

      <RamTemperatureSection serviceOnline={serviceOnline} onOpenDevices={onOpenDevices} />

      <SettingsSection title={t('settings.driveActivity.title')}>
        <SettingToggle
          label={t('settings.driveActivity.label')}
          description={t('settings.driveActivity.description')}
          icon={<HardDrive />}
          iconLeading="subtle"
          anchorId="set-live-drive-activity"
          checked={ui.liveDriveActivity}
          onChange={v => update({ liveDriveActivity: v })}
          disabled={!serviceOnline}
        />
      </SettingsSection>

      {retentionSupported && (
        <>
          <SettingsSection title={t('settings.historyRetention.title')}>
            <SettingSelect
              label={t('settings.historyRetention.label')}
              description={t('settings.historyRetention.description')}
              icon={<Database />}
              iconLeading="subtle"
              anchorId="set-history-retention"
              value={String(ui.historyRetentionDays)}
              options={retentionOptions}
              onChange={onRetentionChange}
              disabled={!serviceOnline}
            />
          </SettingsSection>
          <ConfirmModal
            open={pendingRetention !== null}
            title={t('settings.historyRetention.confirm.title')}
            message={t('settings.historyRetention.confirm.body', { period: pendingRetention === null ? '' : t(PERIOD_KEYS[pendingRetention]) })}
            confirmLabel={t('settings.historyRetention.confirm.confirm')}
            onConfirm={() => {
              if (pendingRetention !== null) update({ historyRetentionDays: pendingRetention });
              setPendingRetention(null);
            }}
            onCancel={() => setPendingRetention(null)}
          />
        </>
      )}

      <SmartPollSection serviceOnline={serviceOnline} />


      <DiagnosticsNotificationsSection />

      <DiagnosticsResetSection />
    </div>
  );
}
