import { SettingsBlock, SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { WingmanIcon } from '../../icons/WingmanIcon';
import { WingmanPicker } from '../WingmanPage/WingmanPicker';
import { WingmanModeSwitch } from '../WingmanPage/WingmanModeSwitch';
import { LOCAL_PROVIDER_IDS } from '../WingmanPage/premiumProvider';
import { WingmanCloudGate } from '../WingmanPage/WingmanCloudGate';
import { WingmanCloudMeter } from './Account/WingmanCloudMeter';
import { useWingmanStatus } from '../../../hooks/useWingmanStatus';
import { useRefreshOnBillingChange, useWingmanCloud } from '../../../hooks/useWingmanCloud';
import { OFFICIAL_BUILD } from '../../../lib/officialBuild';
import { useTranslation } from '../../../lib/i18n';
import { DEV_TOOLS } from '../../../lib/devTools';
import { INTERNAL_ALPHA } from '../../../lib/internalAlpha';
import type { NexusSettings } from '../../../lib/settings';
import { AiIntegrationSection } from './AiIntegrationSection';
import { WingmanLocalModelEffort } from './WingmanLocalModelEffort';
import styles from './SettingsView.module.scss';

interface WingmanTabProps {
  settings: NexusSettings;
  serviceOnline: boolean;
  /** Opens Account > Billing from a Wingman Cloud notice. */
  onOpenBilling?: () => void;
}

/**
 * All AI settings, top to bottom: master, the Local or Cloud switch, Access, MCP, Wingman Local, and Wingman Cloud
 * while Cloud is selected. Everything past MCP, and the switch, ships in dev-tools builds and internal alphas only.
 */
export function WingmanTab({ settings, serviceOnline, onOpenBilling }: WingmanTabProps) {
  const { t } = useTranslation();
  const wingmanBuild = DEV_TOOLS || INTERNAL_ALPHA;
  const { status, setConfig, refresh } = useWingmanStatus(wingmanBuild && serviceOnline);
  const cloud = useWingmanCloud(wingmanBuild && OFFICIAL_BUILD && serviceOnline, status);
  useRefreshOnBillingChange(cloud.billingReadAt, refresh);
  const cloudSelected = status !== null && !LOCAL_PROVIDER_IDS.includes(status.provider);
  return (
    <div className={styles.tabPanel}>
      <AiIntegrationSection
        serviceOnline={serviceOnline}
        numberFormat={settings.general.numberFormat}
        afterMaster={wingmanBuild && status && (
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
        {wingmanBuild && status && cloud.unavailable && (
          <SettingsBlock>
            <WingmanCloudGate unavailable={cloud.unavailable} onOpenBilling={cloud.canOpenBilling ? onOpenBilling : undefined} />
          </SettingsBlock>
        )}
        {wingmanBuild && status && cloudSelected && (
          <SettingsSection title={t('settings.ai.cloud.title')}>
            <SettingRow label={t('wingman.picker.title')} stackOnNarrow>
              <WingmanPicker status={status} onChange={(patch) => { void setConfig(patch); }} />
            </SettingRow>
            {cloud.usage && (
              <WingmanCloudMeter usedPercent={cloud.usage.usedPercent} resetsAt={cloud.usage.resetsAt} exhausted={cloud.usage.exhausted} dateFormat={settings.general.dateFormat} />
            )}
          </SettingsSection>
        )}
      </AiIntegrationSection>
    </div>
  );
}
