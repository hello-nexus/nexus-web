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

/** All AI settings: the MCP server everywhere, the Wingman provider picker (and the local assistant inside AiIntegrationSection) in dev-tools builds. */
export function WingmanTab({ settings, serviceOnline }: WingmanTabProps) {
  const { t } = useTranslation();
  const { status, setConfig } = useWingmanStatus(DEV_TOOLS && serviceOnline);
  return (
    <div className={styles.tabPanel}>
      {DEV_TOOLS && status && (
        <SettingsSection title={t('wingman.title')}>
          <SettingRow label={t('wingman.picker.title')} stackOnNarrow>
            <WingmanPicker status={status} onChange={(patch) => { void setConfig(patch); }} />
          </SettingRow>
        </SettingsSection>
      )}
      <AiIntegrationSection serviceOnline={serviceOnline} numberFormat={settings.general.numberFormat} />
    </div>
  );
}
