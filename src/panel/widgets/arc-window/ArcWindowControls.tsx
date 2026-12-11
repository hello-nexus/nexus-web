import { Orbit, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '../../../components/common/Button/Button';
import { Slider } from '../../../components/common/Slider/Slider';
import { useTranslation } from '../../../lib/i18n';
import type { PanelConfigValue, PanelWidget } from '../../types';
import { SettingsButton, SettingsSelect, SettingsToggle } from '../common/SettingsRow/SettingsRow';
import { CURVE_RANGE, POV_DIST_RANGE, readArcWindowConfig, resetViewPatch, REVEAL_RANGE } from './arcWindowConfig';
import styles from './ArcWindowControls.module.scss';

/**
 * The 3D settings, shown by the panel page directly under the preview while an Arc Window is on the layout: a button
 * that opens and closes a compact curtain of controls. They change what the preview shows, so they sit beside it rather
 * than in the widget's settings, and nothing is ever drawn over the rendered view.
 */
export function ArcWindowControls({ widget, onUpdate }: { widget: PanelWidget; onUpdate: (config: Record<string, PanelConfigValue>) => void }) {
  const { t } = useTranslation();
  const cfg = readArcWindowConfig(widget.config);
  const [open, setOpen] = useState(false);
  const curtainId = useId();
  // A controlled slider needs somewhere for the drag to land before it commits.
  const [drag, setDrag] = useState<{ key: 'curveDeg' | 'povDist' | 'revealIn'; value: number } | null>(null);
  const shown = (key: 'curveDeg' | 'povDist' | 'revealIn') => (drag?.key === key ? drag.value : cfg[key]);
  const commit = (key: 'curveDeg' | 'povDist' | 'revealIn', v: number) => { setDrag(null); onUpdate({ [key]: v }); };

  return (
    <div className={styles.dock}>
      <Button size="sm" icon={<Orbit size={14} />} aria-expanded={open} aria-controls={curtainId} onClick={() => setOpen(o => !o)}>
        {t('arcWindow.panelButton')}
      </Button>
      <div id={curtainId} className={styles.curtain} data-open={open ? 'true' : 'false'} inert={!open}>
        <div className={styles.curtainInner}>
          <div className={styles.controls}>
      <SettingsToggle label={t('arcWindow.settings.followPhone')} checked={cfg.followPhone} onChange={v => onUpdate({ followPhone: v })} />
      <SettingsSelect
        label={t('arcWindow.settings.mount')}
        value={cfg.mount}
        options={[
          // eslint-disable-next-line i18next/no-literal-string -- config enum value
          { value: 'vertical', label: t('arcWindow.settings.mountVertical') },
          // eslint-disable-next-line i18next/no-literal-string -- config enum value
          { value: 'horizontal', label: t('arcWindow.settings.mountHorizontal') },
        ]}
        onChange={v => onUpdate({ mount: v })}
      />
      <Slider
        label={t('arcWindow.settings.distance')}
        value={shown('povDist')}
        min={POV_DIST_RANGE.min}
        max={POV_DIST_RANGE.max}
        step={0.5}
        // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
        orientation="stacked"
        editable
        trackFill
        formatValue={v => t('arcWindow.settings.inches', { n: Math.round(v * 10) / 10 })}
        onChange={v => setDrag({ key: 'povDist', value: v })}
        onCommit={v => commit('povDist', v)}
      />
      <Slider
        label={t('arcWindow.settings.curve')}
        value={shown('curveDeg')}
        min={CURVE_RANGE.min}
        max={CURVE_RANGE.max}
        step={1}
        // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
        orientation="stacked"
        editable
        trackFill
        formatValue={v => t('arcWindow.settings.degrees', { n: Math.round(v) })}
        onChange={v => setDrag({ key: 'curveDeg', value: v })}
        onCommit={v => commit('curveDeg', v)}
      />
      <Slider
        label={t('arcWindow.settings.reveal')}
        value={shown('revealIn')}
        min={REVEAL_RANGE.min}
        max={REVEAL_RANGE.max}
        step={0.1}
        // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
        orientation="stacked"
        editable
        trackFill
        formatValue={v => t('arcWindow.settings.inches', { n: Math.round(v * 10) / 10 })}
        onChange={v => setDrag({ key: 'revealIn', value: v })}
        onCommit={v => commit('revealIn', v)}
      />
      <SettingsButton variant="muted" icon={<RotateCcw size={14} />} onClick={() => onUpdate(resetViewPatch())}>
        {t('arcWindow.settings.resetView')}
      </SettingsButton>
          </div>
        </div>
      </div>
    </div>
  );
}
