import { useTranslation } from '../../../lib/i18n';
import { Select } from '../../common/Select/Select';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import type { WingmanConfigPatch, WingmanEffort, WingmanStatus } from '../../../api/wingman';
import { modelForProvider, modelsFor } from './wingmanUtils';
import styles from './WingmanPage.module.scss';

const EFFORTS: readonly WingmanEffort[] = ['low', 'medium', 'high'];

interface WingmanPickerProps {
  status: WingmanStatus;
  disabled?: boolean;
  /** Applies at once; the page posts the patch and takes the returned status. */
  onChange: (patch: WingmanConfigPatch) => void;
}

/** Dev readout: provider, model and effort. Every change applies immediately. */
export function WingmanPicker({ status, disabled, onChange }: WingmanPickerProps) {
  const { t } = useTranslation();
  const effortLabels: Record<WingmanEffort, string> = {
    low: t('wingman.effort.low'),
    medium: t('wingman.effort.medium'),
    high: t('wingman.effort.high'),
  };

  const providerOptions = status.providers.map((p) => ({
    value: p.id,
    label: p.available ? p.label : t('wingman.provider.unavailable', { label: p.label }),
    disabled: !p.available,
  }));
  const modelOptions = modelsFor(status, status.provider).map((m) => ({ value: m.id, label: m.label }));

  const pickProvider = (id: string) => {
    if (id === status.provider) return;
    const provider = status.providers.find((p) => p.id === id);
    if (!provider) return;
    onChange({ provider: id, model: modelForProvider(provider, status.model) });
  };

  return (
    <div className={styles.picker}>
      <Select
        value={status.provider}
        onChange={pickProvider}
        options={providerOptions}
        disabled={disabled}
        ariaLabel={t('wingman.picker.provider')}
        className={styles.pickerSelect}
      />
      <Select
        value={status.model}
        onChange={(model) => { if (model !== status.model) onChange({ model }); }}
        options={modelOptions}
        disabled={disabled || modelOptions.length === 0}
        ariaLabel={t('wingman.picker.model')}
        className={styles.pickerSelect}
      />
      <ChipGroup
        options={EFFORTS.map((key) => ({ key, label: effortLabels[key] }))}
        activeKey={status.effort}
        onChange={(key) => { if (key !== status.effort) onChange({ effort: key as WingmanEffort }); }}
        ariaLabel={t('wingman.picker.effort')}
      />
    </div>
  );
}
