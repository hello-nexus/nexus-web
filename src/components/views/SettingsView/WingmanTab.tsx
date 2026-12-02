import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { WingmanIcon } from '../../icons/WingmanIcon';
import { WingmanPicker } from '../WingmanPage/WingmanPicker';
import { WingmanModeSwitch } from '../WingmanPage/WingmanModeSwitch';
import { LOCAL_PROVIDER_IDS } from '../WingmanPage/premiumProvider';
import { useWingmanStatus } from '../../../hooks/useWingmanStatus';
import { useTranslation } from '../../../lib/i18n';
import { DEV_TOOLS } from '../../../lib/devTools';
import type { NexusSettings } from '../../../lib/settings';
import { AiIntegrationSection } from './AiIntegrationSection';
import { WingmanWidgetsSection } from '../WingmanPage/WingmanWidgetsSection';
import { WingmanLocalModelEffort } from './WingmanLocalModelEffort';
import styles from './SettingsView.module.scss';

interface WingmanTabProps {
  settings: NexusSettings;
  serviceOnline: boolean;
}

/**
 * All AI settings, top to bottom: master, the Local or Cloud switch, Access, MCP, Wingman Local, and Wingman Cloud
 * while Cloud is selected. Everything past MCP, and the switch, is dev-tools only.
 */
export function WingmanTab({ settings, serviceOnline }: WingmanTabProps) {
  const { t } = useTranslation();
  const { status, setConfig } = useWingmanStatus(DEV_TOOLS && serviceOnline);
  const cloudSelected = status !== null && !LOCAL_PROVIDER_IDS.includes(status.provider);
  return (
    <div className={styles.tabPanel}>
      <AiIntegrationSection
        serviceOnline={serviceOnline}
        numberFormat={settings.general.numberFormat}
        afterMaster={DEV_TOOLS && status && (
          <SettingRow label={t('wingman.picker.provider')} icon={<WingmanIcon />} iconLeading="subtle" stackOnNarrow>
            <WingmanModeSwitch status={status} onChange={(patch) => { void setConfig(patch); }} />
          </SettingRow>
        )}
        renderLocalExtra={(assistant, apply) => status && (
          <WingmanLocalModelEffort
            assistant={assistant}
            serviceOnline={serviceOnline}
            onStatus={apply}
            effort={status.effort}
            onEffort={(effort) => { void setConfig({ effort }); }}
          />
        )}
      >
        {DEV_TOOLS && status && cloudSelected && (
          <SettingsSection title={t('settings.ai.cloud.title')}>
            <SettingRow label={t('wingman.picker.title')} stackOnNarrow>
              <WingmanPicker status={status} onChange={(patch) => { void setConfig(patch); }} />
            </SettingRow>
          </SettingsSection>
        )}
        <WingmanWidgetsSection enabled={DEV_TOOLS && serviceOnline} />
      </AiIntegrationSection>
    </div>
  );
}
