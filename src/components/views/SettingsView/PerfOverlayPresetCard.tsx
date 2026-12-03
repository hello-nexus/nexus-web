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

/**
 * One preset card: a thumbnail scaled to fit, then a name row that also holds a saved preset's rename and delete.
 * The name is the card's one button; clicking the thumbnail selects too, without a second tab stop.
 * Memoized with stable callbacks so an edit elsewhere re-renders only the cards it touches.
 */
export const PerfOverlayPresetCard = memo(function PerfOverlayPresetCard({
  preset, name, selected, modified, disabled, catalog, onSelect, onRename, onDelete,
}: CardProps) {
  const { t } = useTranslation();
  const select = () => { if (!selected && !disabled) onSelect(preset.id); };
  return (
    <div className={styles.card} data-selected={selected ? 'true' : undefined} data-disabled={disabled ? 'true' : undefined}>
      <div className={styles.cardThumb} onClick={select}>
        <PerfOverlayPreview look={preset.config} catalog={catalog} variant="card" />
      </div>
      <div className={styles.cardName}>
        <button type="button" className={styles.cardSelect} aria-pressed={selected} disabled={disabled} onClick={select}>
          <span className={styles.cardNameText}>{name}</span>
          {selected && modified && <span className={styles.edited}>{t('settings.perfOverlay.presets.edited')}</span>}
        </button>
        {!preset.builtIn && (
          <span className={styles.cardActions}>
            <HoverTooltip body={t('settings.perfOverlay.presets.rename')} side="top">
              <Button
                type="button" tone="ghost" size="sm" icon={<Pencil size={12} />} disabled={disabled}
                aria-label={t('settings.perfOverlay.presets.renameNamed', { name })}
                onClick={() => onRename(preset)}
              />
            </HoverTooltip>
            <HoverTooltip body={t('settings.perfOverlay.presets.delete')} side="top">
              <Button
                type="button" tone="ghost" size="sm" icon={<Trash2 size={12} />} disabled={disabled}
                aria-label={t('settings.perfOverlay.presets.deleteNamed', { name })}
                onClick={() => onDelete(preset)}
              />
            </HoverTooltip>
          </span>
        )}
      </div>
    </div>
  );
});
