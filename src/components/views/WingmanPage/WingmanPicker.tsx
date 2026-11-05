import { useTranslation } from '../../../lib/i18n';
import { Select } from '../../common/Select/Select';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import type { WingmanConfigPatch, WingmanEffort, WingmanStatus } from '../../../api/wingman';
import { modelsFor } from './wingmanUtils';
import styles from './WingmanPage.module.scss';

const EFFORTS: readonly WingmanEffort[] = ['low', 'medium', 'high'];

/** Low, medium and high; shared by the cloud picker and the local row so both read the same. */
export function WingmanEffortChips({ effort, onChange }: { effort: WingmanEffort; onChange: (effort: WingmanEffort) => void }) {
  const { t } = useTranslation();
  const labels: Record<WingmanEffort, string> = {
    low: t('wingman.effort.low'),
    medium: t('wingman.effort.medium'),
    high: t('wingman.effort.high'),
  };
  return (
    <ChipGroup
      options={EFFORTS.map((key) => ({ key, label: labels[key] }))}
      activeKey={effort}
      onChange={(key) => { if (key !== effort) onChange(key as WingmanEffort); }}
      ariaLabel={t('wingman.picker.effort')}
    />
  );
}

interface WingmanPickerProps {
  status: WingmanStatus;
  disabled?: boolean;
  /** Applies at once; the page posts the patch and takes the returned status. */
  onChange: (patch: WingmanConfigPatch) => void;
}

/** Model and effort of the active provider, whatever it is. The provider itself is chosen by the mode switch. */
export function WingmanPicker({ status, disabled, onChange }: WingmanPickerProps) {
  const { t } = useTranslation();
  const modelOptions = modelsFor(status, status.provider).map((m) => ({ value: m.id, label: m.label }));
  return (
    <div className={styles.picker}>
      <Select
        value={status.model}
        onChange={(model) => { if (model !== status.model) onChange({ model }); }}
        options={modelOptions}
        disabled={disabled || modelOptions.length === 0}
        ariaLabel={t('wingman.picker.model')}
        className={styles.pickerSelect}
      />
      <WingmanEffortChips effort={status.effort} onChange={(effort) => onChange({ effort })} />
    </div>
  );
}
