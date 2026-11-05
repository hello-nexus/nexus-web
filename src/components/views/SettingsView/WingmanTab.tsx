import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { WingmanPicker } from '../WingmanPage/WingmanPicker';
import { useWingmanStatus } from '../../../hooks/useWingmanStatus';
import { useTranslation } from '../../../lib/i18n';
import { DEV_TOOLS } from '../../../lib/devTools';
import type { NexusSettings } from '../../../lib/settings';
import { AiIntegrationSection } from './AiIntegrationSection';
import styles from './SettingsView.module.scss';

interface WingmanTabProps {
  settings: NexusSettings;
  serviceOnline: boolean;
}

/** All AI settings, top to bottom: master, Access, MCP, Wingman Local (dev-tools builds), then the Wingman Cloud provider picker (dev-tools builds). */
export function WingmanTab({ settings, serviceOnline }: WingmanTabProps) {
  const { t } = useTranslation();
  const { status, setConfig } = useWingmanStatus(DEV_TOOLS && serviceOnline);
  return (
    <div className={styles.tabPanel}>
      <AiIntegrationSection serviceOnline={serviceOnline} numberFormat={settings.general.numberFormat}>
        {DEV_TOOLS && status && (
          <SettingsSection title={t('settings.ai.cloud.title')}>
            <SettingRow label={t('wingman.picker.title')} stackOnNarrow>
              <WingmanPicker status={status} onChange={(patch) => { void setConfig(patch); }} />
            </SettingRow>
          </SettingsSection>
        )}
      </AiIntegrationSection>
    </div>
  );
}
