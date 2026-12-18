import { useTranslation } from '../../lib/i18n';
import type { DockEdge } from '../engine/paginate';
import { SettingsSection, SettingsSelect, SettingsToggle } from '../widgets/common/SettingsRow/SettingsRow';

/** A widget's dock settings, shared by the on-panel sheet and the device page. */
export function DockSettings({ edge, taken, onToggle, onEdgeChange }: {
  // The edge this widget is docked on; null while it is not docked.
  edge: DockEdge | null;
  // Another widget already holds the panel's dock.
  taken: boolean;
  onToggle: () => void;
  onEdgeChange: (edge: DockEdge) => void;
}) {
  const { t } = useTranslation();
  const positions = [
    { value: 'top', label: t('panel.editor.dock.top') },
    { value: 'bottom', label: t('panel.editor.dock.bottom') },
  ];
  return (
    <SettingsSection title={t('panel.editor.dock.title')}>
      <SettingsToggle
        label={t('panel.editor.dock')}
        description={t(taken ? 'panel.dock.taken' : 'panel.editor.dock.hint')}
        checked={edge !== null}
        disabled={taken}
        onChange={onToggle}
      />
      {edge !== null && (
        <SettingsSelect
          label={t('panel.editor.dock.position')}
          value={edge}
          options={positions}
          onChange={value => onEdgeChange(value === 'top' ? 'top' : 'bottom')}
        />
      )}
    </SettingsSection>
  );
}
