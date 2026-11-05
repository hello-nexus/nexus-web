import { useState } from 'react';
import { Select } from '../../common/Select/Select';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { useToastSafe } from '../../common/Toast/Toast';
import { selectActiveModel, type AiAssistantStatus } from '../../../api/aiIntegration';
import type { WingmanEffort } from '../../../api/wingman';
import { WingmanEffortChips } from '../WingmanPage/WingmanPicker';
import { useTranslation } from '../../../lib/i18n';
import styles from './SettingsView.module.scss';

interface WingmanLocalModelEffortProps {
  assistant: AiAssistantStatus;
  serviceOnline: boolean;
  onStatus: (next: AiAssistantStatus) => void;
  effort: WingmanEffort;
  onEffort: (effort: WingmanEffort) => void;
}

/** Model and effort inside Wingman Local: installed models set the active one, as the page picker does. */
export function WingmanLocalModelEffort({ assistant, serviceOnline, onStatus, effort, onEffort }: WingmanLocalModelEffortProps) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const [mutating, setMutating] = useState(false);
  const options = assistant.installedModels.map((m) => ({ value: m.id, label: assistant.catalog.find((c) => c.id === m.id)?.label ?? m.id }));

  const choose = async (model: string) => {
    if (mutating || model === assistant.activeModel) return;
    setMutating(true);
    try {
      const result = await selectActiveModel(model).catch(() => null);
      if (result?.kind === 'ok') onStatus(result.status);
      else push({ title: t(result?.kind === 'busy' ? 'wingman.busy' : 'wingman.model.changeFailed') });
    } finally {
      setMutating(false);
    }
  };

  return (
    <SettingRow label={t('wingman.picker.title')} stackOnNarrow align="start">
      <div className={styles.modelList}>
        <Select
          value={assistant.activeModel}
          onChange={(model) => { void choose(model); }}
          options={options}
          disabled={!serviceOnline || mutating || assistant.busy != null || options.length === 0}
          ariaLabel={t('wingman.picker.model')}
        />
        <WingmanEffortChips effort={effort} onChange={onEffort} />
        <p className={styles.note}>{t('wingman.effort.localHint')}</p>
      </div>
    </SettingRow>
  );
}
