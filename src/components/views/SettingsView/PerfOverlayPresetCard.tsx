import { memo } from 'react';
import { Pencil } from 'lucide-react';
import type { PerfOverlayPreset } from '../../../api/perfOverlay';
import { CardDeleteButton } from '../../common/CardDeleteButton/CardDeleteButton';
import { EffectCard } from '../../common/EffectCard/EffectCard';
import { useTranslation } from '../../../lib/i18n';
import { PerfOverlayPreview } from './PerfOverlayPreview';
import styles from './PerfOverlayModal.module.scss';

interface CardProps {
  preset: PerfOverlayPreset;
  /** The name shown: the user's own verbatim, or the localized default. */
  name: string;
  selected: boolean;
  disabled: boolean;
  onSelect: (id: string) => void;
  onRename: (preset: PerfOverlayPreset) => void;
  onDelete: (preset: PerfOverlayPreset) => void;
}

/**
 * One preset, drawn with the same card the Lighting effects grid uses: the overlay scaled into the flat thumbnail,
 * the name over its lower part, the selected ring on the chosen one. Every preset can be renamed; a saved one can
 * also be deleted. Memoized with stable callbacks so an edit elsewhere re-renders only the cards it touches.
 */
export const PerfOverlayPresetCard = memo(function PerfOverlayPresetCard({
  preset, name, selected, disabled, onSelect, onRename, onDelete,
}: CardProps) {
  const { t } = useTranslation();
  return (
    <EffectCard
      overlay
      asDiv
      noPressedState={false}
      keepCase={preset.name !== null}
      {...(preset.name !== null ? { labelClassName: styles.keepCaseLabel } : {})}
      label={name}
      thumbUrl={null}
      thumbStatic
      active={selected}
      disabled={disabled}
      thumbOverlay={<PerfOverlayPreview look={preset.config} />}
      cornerBadge={(
        <CardDeleteButton
          className={styles.renameSlot}
          icon={<Pencil size={12} strokeWidth={2.5} />}
          ariaLabel={t('settings.perfOverlay.presets.renameNamed', { name })}
          title={t('settings.perfOverlay.presets.rename')}
          onDelete={() => onRename(preset)}
        />
      )}
      {...(!preset.builtIn ? { onDelete: () => onDelete(preset), deleteAriaLabel: t('settings.perfOverlay.presets.deleteNamed', { name }) } : {})}
      onClick={() => { if (!selected) onSelect(preset.id); }}
    />
  );
});
