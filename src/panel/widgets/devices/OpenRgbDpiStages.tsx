import { useRef, useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useOpenRgbDpiStages } from '../../../hooks/useOpenRgbDpiStages';
import type { DpiStage, DpiStagesWrite } from '../../../api/openRgbDpiStages';
import { Button } from '../../../components/common/Button/Button';
import { Notice } from '../../../components/common/Notice/Notice';
import { Slider } from '../../../components/common/Slider/Slider';
import { CollapsibleSection } from '../../../components/common/CollapsibleSection/CollapsibleSection';
import { ColorSwatchPicker } from '../../../components/common/ColorSwatchPicker/ColorSwatchPicker';
import { HoverTooltip } from '../../../components/common/HoverTooltip/HoverTooltip';
import { appendedStage, canAddStage, canRemoveStage, clampDpi, dpiStagesEditable, withoutStage, withStageColor, withStageDpi } from './dpiStageUtils';
import styles from './DevicesPage.module.scss';

/**
 * The DPI stages Nexus keeps for a mouse whose own stages it cannot set. It
 * renders only while the service says the stages are editable. Every change
 * applies at once (a drag on release, a typed value on Enter) and sends the
 * whole list; a rejection shows a translated message and reverts the list.
 */
export function OpenRgbDpiStages({ deviceId, name, enabled = true }: { deviceId: string; name: string; enabled?: boolean }) {
  const { t } = useTranslation();
  const { state, save, reset } = useOpenRgbDpiStages(deviceId, enabled);
  const [open, setOpen] = useState(true);
  // The list a row shows while its drag or write is in flight.
  const [draft, setDraft] = useState<DpiStage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = useRef(0);
  // One stable id per row, so removing a row does not hand its state to the next.
  const ids = useRef<number[]>([]);
  const nextId = useRef(0);

  if (!dpiStagesEditable(state)) return null;

  const stages = draft ?? state.stages;
  if (ids.current.length !== stages.length) ids.current = stages.map(() => nextId.current++);

  const settle = (mine: number, res: DpiStagesWrite) => {
    // A newer write owns the draft and the message now.
    if (mine !== token.current) return;
    setDraft(null);
    setError(res.ok ? null : t(errorKey(res.status)));
  };
  const errorKey = (status: number) => (
    status === 400 ? 'devices.openrgb.dpiInvalid'
      : status === 409 ? 'devices.openrgb.dpiOwnStages'
        : status === 503 ? 'devices.openrgb.dpiOffline'
          : 'devices.openrgb.dpiFailed'
  );
  const commit = (next: DpiStage[]) => {
    const mine = ++token.current;
    setDraft(next);
    void save(next).then(res => settle(mine, res));
  };
  const doReset = () => {
    const mine = ++token.current;
    setDraft(state.defaults);
    void reset().then(res => settle(mine, res));
  };

  return (
    <div className={styles.zoneSizes}>
      <CollapsibleSection
        compact
        title={t('devices.openrgb.dpiStages')}
        open={open}
        onToggle={() => setOpen(o => !o)}
        ariaLabel={t('devices.openrgb.dpiStagesToggle', { name })}
      >
        <div className={styles.dpiList}>
          {stages.map((stage, i) => (
            <div key={ids.current[i]} className={styles.dpiRow}>
              {/* A fixed slot, so marking the current stage never moves the row. */}
              {i === state.currentStage ? (
                <HoverTooltip body={t('devices.openrgb.dpiStageCurrent')}>
                  <span className={`${styles.dpiCurrent} ${styles.dpiCurrentOn}`} role="img" aria-label={t('devices.openrgb.dpiStageCurrent')} />
                </HoverTooltip>
              ) : (
                <span className={styles.dpiCurrent} aria-hidden="true" />
              )}
              <div className={styles.dpiSlider}>
                <Slider
                  orientation="inline"
                  editable
                  trackFill
                  label={t('devices.openrgb.dpiStage', { n: i + 1 })}
                  value={stage.dpi}
                  min={state.minDpi}
                  max={state.maxDpi}
                  step={state.stepDpi}
                  onPointerCancel={() => { token.current++; setDraft(null); }}
                  onChange={v => { token.current++; setDraft(withStageDpi(stages, i, clampDpi(state, v))); }}
                  onCommit={v => commit(withStageDpi(stages, i, clampDpi(state, v)))}
                />
              </div>
              <ColorSwatchPicker
                value={stage.color}
                ariaLabel={t('devices.openrgb.dpiStageColor', { n: i + 1 })}
                onCommit={hex => commit(withStageColor(stages, i, hex))}
              />
              <Button
                size="sm"
                tone="ghost"
                icon={<Trash2 size={14} />}
                aria-label={t('devices.openrgb.dpiRemove', { n: i + 1 })}
                title={t('devices.openrgb.dpiRemove', { n: i + 1 })}
                disabled={!canRemoveStage(stages)}
                onClick={() => { ids.current.splice(i, 1); commit(withoutStage(stages, i)); }}
              />
            </div>
          ))}
        </div>
        <div className={styles.dpiActions}>
          <Button size="sm" tone="neutral" icon={<Plus size={14} />} disabled={!canAddStage(state, stages)} onClick={() => { ids.current.push(nextId.current++); commit(appendedStage(state, stages)); }}>
            {t('devices.openrgb.dpiAdd')}
          </Button>
          <Button size="sm" tone="ghost" icon={<RotateCcw size={14} />} disabled={!state.custom && draft === null} onClick={doReset}>
            {t('devices.openrgb.dpiReset')}
          </Button>
        </div>
        {error && <Notice tone="critical" role="alert">{error}</Notice>}
      </CollapsibleSection>
    </div>
  );
}
