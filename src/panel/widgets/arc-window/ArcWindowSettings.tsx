import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Slider } from '../../../components/common/Slider/Slider';
import { useTranslation } from '../../../lib/i18n';
import type { WidgetSettingsProps } from '../types';
import { DEV_TOOLS } from '../../../lib/devTools';
import { SettingsButton, SettingsHint, SettingsSection, SettingsSelect, SettingsToggle } from '../common/SettingsRow/SettingsRow';
import { ARC_SCENE_IDS } from './sceneIds';
import { CURVE_RANGE, POV_DIST_RANGE, readArcWindowConfig, resetViewPatch, REVEAL_RANGE } from './arcWindowConfig';

export function ArcWindowSettings({ widget, onUpdate }: WidgetSettingsProps) {
  const { t } = useTranslation();
  const cfg = readArcWindowConfig(widget.config);
  // A controlled slider needs somewhere for the drag to land before it commits.
  const [curveDrag, setCurveDrag] = useState<number | null>(null);
  const [distDrag, setDistDrag] = useState<number | null>(null);
  const [revealDrag, setRevealDrag] = useState<number | null>(null);

  return (
    <SettingsSection title={t('arcWindow.settings.title')}>
      <SettingsSelect
        label={t('arcWindow.settings.scene')}
        value={cfg.scene}
        options={ARC_SCENE_IDS.map(id => ({ value: id, label: t(`arcWindow.scene.${id}`) }))}
        onChange={v => onUpdate({ scene: v })}
      />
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
        label={t('arcWindow.settings.curve')}
        value={curveDrag ?? cfg.curveDeg}
        min={CURVE_RANGE.min}
        max={CURVE_RANGE.max}
        step={1}
        // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
        orientation="stacked"
        editable
        trackFill
        formatValue={v => t('arcWindow.settings.degrees', { n: Math.round(v) })}
        onChange={v => setCurveDrag(v)}
        onCommit={v => { setCurveDrag(null); onUpdate({ curveDeg: v }); }}
      />
      <Slider
        label={t('arcWindow.settings.distance')}
        value={distDrag ?? cfg.povDist}
        min={POV_DIST_RANGE.min}
        max={POV_DIST_RANGE.max}
        step={0.5}
        // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
        orientation="stacked"
        editable
        trackFill
        formatValue={v => t('arcWindow.settings.inches', { n: Math.round(v * 10) / 10 })}
        onChange={v => setDistDrag(v)}
        onCommit={v => { setDistDrag(null); onUpdate({ povDist: v }); }}
      />
      <Slider
        label={t('arcWindow.settings.reveal')}
        value={revealDrag ?? cfg.revealIn}
        min={REVEAL_RANGE.min}
        max={REVEAL_RANGE.max}
        step={0.1}
        // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
        orientation="stacked"
        editable
        trackFill
        formatValue={v => t('arcWindow.settings.inches', { n: Math.round(v * 10) / 10 })}
        onChange={v => setRevealDrag(v)}
        onCommit={v => { setRevealDrag(null); onUpdate({ revealIn: v }); }}
      />
      {DEV_TOOLS && (
        <SettingsToggle
          label={t('arcWindow.settings.followPhone')}
          description={t('arcWindow.settings.followPhoneHint')}
          checked={cfg.followPhone}
          onChange={v => onUpdate({ followPhone: v })}
        />
      )}
      <SettingsButton variant="muted" icon={<RotateCcw size={14} />} onClick={() => onUpdate(resetViewPatch())}>
        {t('arcWindow.settings.resetView')}
      </SettingsButton>
      <SettingsHint>{t('arcWindow.settings.hint')}</SettingsHint>
    </SettingsSection>
  );
}

export default ArcWindowSettings;
