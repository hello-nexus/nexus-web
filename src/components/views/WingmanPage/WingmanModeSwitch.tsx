import { Cloud, Cpu } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import type { WingmanConfigPatch, WingmanStatus } from '../../../api/wingman';
import { clearWingmanProIntent } from '../../../lib/wingmanProIntent';
import { LOCAL_PROVIDER_IDS } from './premiumProvider';
import { modelForProvider } from './wingmanUtils';

interface WingmanModeSwitchProps {
  status: WingmanStatus;
  disabled?: boolean;
  onChange: (patch: WingmanConfigPatch) => void;
}

/** Local or Wingman Pro: the one provider choice, shown in Settings. */
export function WingmanModeSwitch({ status, disabled, onChange }: WingmanModeSwitchProps) {
  const { t } = useTranslation();
  const local = status.providers.find((p) => LOCAL_PROVIDER_IDS.includes(p.id));
  const cloud = status.providers.find((p) => !LOCAL_PROVIDER_IDS.includes(p.id) && p.available && p.models.length > 0);
  const mode = local && local.id === status.provider ? 'local' : 'cloud';
  const pick = (key: string) => {
    const provider = key === 'local' ? local : cloud;
    if (!provider || key === mode) return;
    clearWingmanProIntent();
    onChange({ provider: provider.id, model: modelForProvider(provider, status.model) });
  };
  // A disabled chip cannot take focus, so it carries no tooltip (its accessible name stays).
  const localOff = disabled || !local;
  const cloudOff = disabled || !cloud;
  return (
    <ChipGroup
      options={[
        // eslint-disable-next-line i18next/no-literal-string -- mode enum value
        { key: 'local', label: <><Cpu size={14} aria-hidden /><span>{t('wingman.mode.local')}</span></>, ariaLabel: t('wingman.mode.local'), disabled: localOff },
        // eslint-disable-next-line i18next/no-literal-string -- mode enum value
        { key: 'cloud', label: <><Cloud size={14} aria-hidden /><span>{t('wingman.mode.cloud')}</span></>, ariaLabel: t('wingman.mode.cloud'), disabled: cloudOff },
      ]}
      activeKey={mode}
      onChange={pick}
      ariaLabel={t('wingman.picker.provider')}
    />
  );
}
