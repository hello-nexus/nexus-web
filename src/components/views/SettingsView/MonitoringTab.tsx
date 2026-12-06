import { Activity, BatteryCharging, HardDrive, Stethoscope, Zap } from 'lucide-react';
import { Badge } from '../../common/Badge/Badge';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SettingToggle } from '../../common/SettingRow/SettingRow';
import { MonitoringEventsSettings } from '../../../panel/widgets/monitoring/page/MonitoringEventsSettings';
import { DiagnosticsNotificationsSection, DiagnosticsResetSection } from './DiagnosticsSettingsSections';
import { SmartPollSection } from './SmartPollSection';
import { RamTemperatureSection } from './RamTemperatureSection';
import { PerfOverlaySection } from './PerfOverlaySection';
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

export function MonitoringTab({ settings, updateGeneral, serviceOnline, platform = '', onOpenDevices }: MonitoringTabProps) {
  const { t } = useTranslation();
  const { settings: ui, update } = useUiSettings();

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

      <SmartPollSection serviceOnline={serviceOnline} />


      <DiagnosticsNotificationsSection />

      <DiagnosticsResetSection />
    </div>
  );
}
