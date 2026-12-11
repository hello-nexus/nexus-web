import { Orbit, RotateCcw } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../../components/common/Button/Button';
import { Slider } from '../../../components/common/Slider/Slider';
import { useTranslation } from '../../../lib/i18n';
import type { PanelConfigValue, PanelWidget } from '../../types';
import { SettingsButton, SettingsSelect, SettingsToggle } from '../common/SettingsRow/SettingsRow';
import { CURVE_RANGE, MOTION_STRENGTH_RANGE, POV_DIST_RANGE, readArcWindowConfig, resetViewPatch, REVEAL_RANGE, VIEW_RANGE_RANGE } from './arcWindowConfig';
import { ViewPuck } from './ViewPuck';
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
  const rootRef = useRef<HTMLDivElement>(null);
  // The panel page's preview pane this sits under, which the puck is placed in.
  const [pane, setPane] = useState<HTMLElement | null>(null);
  useEffect(() => { setPane(rootRef.current?.closest<HTMLElement>('[data-controls="true"]') ?? null); }, []);
  // A controlled slider needs somewhere for the drag to land before it commits.
  const [drag, setDrag] = useState<{ key: 'curveDeg' | 'povDist' | 'revealIn' | 'motionStrength' | 'viewRange'; value: number } | null>(null);
  const shown = (key: 'curveDeg' | 'povDist' | 'revealIn' | 'motionStrength' | 'viewRange') => (drag?.key === key ? drag.value : cfg[key]);
  const commit = (key: 'curveDeg' | 'povDist' | 'revealIn' | 'motionStrength' | 'viewRange', v: number) => { setDrag(null); onUpdate({ [key]: v }); };

  return (
    <div className={styles.dock} ref={rootRef}>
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
                { value: 'auto', label: t('arcWindow.settings.mountAuto') },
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
            <Slider
              label={t('arcWindow.settings.motionStrength')}
              value={shown('motionStrength')}
              min={MOTION_STRENGTH_RANGE.min}
              max={MOTION_STRENGTH_RANGE.max}
              step={0.05}
              // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
              orientation="stacked"
              editable
              trackFill
              formatValue={v => t('arcWindow.settings.percent', { n: Math.round(v * 100) })}
              entryMap={{ toEntry: v => Math.round(v * 100), fromEntry: v => v / 100 }}
              onChange={v => setDrag({ key: 'motionStrength', value: v })}
              onCommit={v => commit('motionStrength', v)}
            />
            <Slider
              label={t('arcWindow.settings.viewRange')}
              value={shown('viewRange')}
              min={VIEW_RANGE_RANGE.min}
              max={VIEW_RANGE_RANGE.max}
              step={0.05}
              // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
              orientation="stacked"
              editable
              trackFill
              formatValue={v => t('arcWindow.settings.percent', { n: Math.round(v * 100) })}
              entryMap={{ toEntry: v => Math.round(v * 100), fromEntry: v => v / 100 }}
              onChange={v => setDrag({ key: 'viewRange', value: v })}
              onCommit={v => commit('viewRange', v)}
            />
            <SettingsButton variant="muted" icon={<RotateCcw size={14} />} onClick={() => onUpdate(resetViewPatch())}>
              {t('arcWindow.settings.resetView')}
            </SettingsButton>
          </div>
        </div>
      </div>
      {open && !cfg.followPhone && pane && createPortal(
        <ViewPuck pane={pane} widgetId={widget.id} povX={cfg.povX} povY={cfg.povY} onCommit={(x, y) => onUpdate({ povX: Math.round(x * 100) / 100, povY: Math.round(y * 100) / 100 })} />,
        pane,
      )}
    </div>
  );
}
