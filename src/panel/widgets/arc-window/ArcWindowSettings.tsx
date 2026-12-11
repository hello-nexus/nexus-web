import { useTranslation } from '../../../lib/i18n';
import type { WidgetSettingsProps } from '../types';
import { SettingsHint, SettingsSection, SettingsSelect } from '../common/SettingsRow/SettingsRow';
import { readArcWindowConfig } from './arcWindowConfig';
import { ARC_SCENE_IDS } from './sceneIds';

// The perspective controls (follow phone, reset view, distance, curve, depth, mount) sit under the panel preview,
// see ArcWindowControls; only what the window looks out onto is chosen here.
export function ArcWindowSettings({ widget, onUpdate }: WidgetSettingsProps) {
  const { t } = useTranslation();
  const cfg = readArcWindowConfig(widget.config);
  return (
    <SettingsSection title={t('arcWindow.settings.title')}>
      <SettingsSelect
        label={t('arcWindow.settings.scene')}
        value={cfg.scene}
        options={ARC_SCENE_IDS.map(id => ({ value: id, label: t(`arcWindow.scene.${id}`) }))}
        onChange={v => onUpdate({ scene: v })}
      />
      <SettingsHint>{t('arcWindow.settings.hint')}</SettingsHint>
    </SettingsSection>
  );
}

export default ArcWindowSettings;
