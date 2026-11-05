import { useState } from 'react';
import { Badge } from '../../common/Badge/Badge';
import { Button } from '../../common/Button/Button';
import { Select } from '../../common/Select/Select';
import { UsageBar } from '../../common/UsageBar/UsageBar';
import { loadModel, selectActiveModel, unloadModel, type AiAssistantStatus, type ModelActionResult } from '../../../api/aiIntegration';
import { useToastSafe } from '../../common/Toast/Toast';
import { useTranslation } from '../../../lib/i18n';
import { formatDecimal } from './wingmanUtils';
import styles from './WingmanModelControl.module.scss';

const FAILURE_KEYS = {
  busy: 'wingman.busy',
  unreachable: 'wingman.model.unreachable',
  error: 'wingman.model.changeFailed',
} as const;

interface WingmanModelControlProps {
  assistant: AiAssistantStatus;
  serviceOnline: boolean;
  /** Takes the status a mutation returned. */
  onStatus: (next: AiAssistantStatus) => void;
  /** An ask is running; the service refuses model changes while one holds the lock. */
  askPending?: boolean;
}

/** GPU memory bar with the loaded model's share, the loaded-model indicator, Load/Unload and the installed-model picker. */
export function WingmanModelControl({ assistant, serviceOnline, onStatus, askPending = false }: WingmanModelControlProps) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const [mutating, setMutating] = useState(false);

  const labelOf = (id: string) => assistant.catalog.find((m) => m.id === id)?.label ?? id;
  const loaded = assistant.loadedModel ?? null;
  const total = assistant.gpuMemoryGb;
  const used = assistant.gpuMemoryUsedGb ?? null;
  const target = assistant.activeModel;
  const installedIds = assistant.installedModels.map((m) => m.id);
  const options = installedIds.map((id) => ({ value: id, label: labelOf(id) }));
  const locked = !serviceOnline || mutating || askPending || assistant.busy != null;

  const run = async (request: () => Promise<ModelActionResult>) => {
    if (mutating) return;
    setMutating(true);
    try {
      const result = await request().catch((): ModelActionResult => ({ kind: 'error' }));
      if (result.kind === 'ok') onStatus(result.status);
      else push({ title: t(FAILURE_KEYS[result.kind]) });
    } finally {
      setMutating(false);
    }
  };

  return (
    <div className={styles.root}>
      <div className={styles.row}>
        {loaded
          ? <Badge label={t('wingman.model.loaded', { model: labelOf(loaded.id) })} color="var(--good)" uppercase={false} />
          : <Badge label={t('wingman.model.none')} uppercase={false} />}
        {installedIds.length > 0 && (
          <Select
            value={target}
            onChange={(model) => { if (model !== target) void run(() => selectActiveModel(model)); }}
            options={options}
            disabled={locked}
            ariaLabel={t('wingman.picker.model')}
            className={styles.select}
          />
        )}
        {loaded ? (
          <Button size="sm" onClick={() => { void run(unloadModel); }} disabled={locked}>{t('wingman.model.unload')}</Button>
        ) : (
          <Button size="sm" tone="accent" onClick={() => { void run(() => loadModel(target)); }} disabled={locked || assistant.runtimeState !== 'running' || target === '' || !installedIds.includes(target)}>
            {t('wingman.model.load')}
          </Button>
        )}
      </div>
      {total !== null && total > 0 && used !== null && (
        <div className={styles.memory}>
          <UsageBar value={used / total} partValue={loaded ? loaded.vramGb / total : undefined} />
          <span className={styles.caption}>{t('wingman.model.memory', { used: formatDecimal(used), total: formatDecimal(total) })}</span>
        </div>
      )}
    </div>
  );
}
