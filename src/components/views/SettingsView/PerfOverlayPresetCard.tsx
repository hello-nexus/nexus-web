import { memo } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { PerfOverlayCatalogEntry, PerfOverlayPreset } from '../../../api/perfOverlay';
import { Button } from '../../common/Button/Button';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { useTranslation } from '../../../lib/i18n';
import { PerfOverlayPreview } from './PerfOverlayPreview';
import styles from './PerfOverlayModal.module.scss';

interface CardProps {
  preset: PerfOverlayPreset;
  name: string;
  selected: boolean;
  /** Only meaningful on the selected card. */
  modified: boolean;
  disabled: boolean;
  catalog: readonly PerfOverlayCatalogEntry[];
  onSelect: (id: string) => void;
  onRename: (preset: PerfOverlayPreset) => void;
  onDelete: (preset: PerfOverlayPreset) => void;
}

/** One preset card. Memoized with stable callbacks so an edit elsewhere re-renders only the cards it touches. */
export const PerfOverlayPresetCard = memo(function PerfOverlayPresetCard({
  preset, name, selected, modified, disabled, catalog, onSelect, onRename, onDelete,
}: CardProps) {
  const { t } = useTranslation();
  return (
    <div className={styles.cardWrap}>
      <button
        type="button"
        className={styles.card}
        data-selected={selected ? 'true' : undefined}
        aria-pressed={selected}
        disabled={disabled}
        onClick={() => { if (!selected) onSelect(preset.id); }}
      >
        <PerfOverlayPreview look={preset.config} catalog={catalog} variant="card" />
        <span className={styles.cardName}>
          <span className={styles.cardNameText}>{name}</span>
          {selected && modified && <span className={styles.edited}>{t('settings.perfOverlay.presets.edited')}</span>}
        </span>
      </button>
      {!preset.builtIn && (
        <span className={styles.cardActions}>
          <HoverTooltip body={t('settings.perfOverlay.presets.rename')} side="top">
            <Button
              type="button" tone="ghost" size="sm" icon={<Pencil size={13} />} disabled={disabled}
              aria-label={t('settings.perfOverlay.presets.renameNamed', { name })}
              onClick={() => onRename(preset)}
            />
          </HoverTooltip>
          <HoverTooltip body={t('settings.perfOverlay.presets.delete')} side="top">
            <Button
              type="button" tone="ghost" size="sm" icon={<Trash2 size={13} />} disabled={disabled}
              aria-label={t('settings.perfOverlay.presets.deleteNamed', { name })}
              onClick={() => onDelete(preset)}
            />
          </HoverTooltip>
        </span>
      )}
    </div>
  );
});
