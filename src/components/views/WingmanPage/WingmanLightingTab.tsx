import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { startAnimate } from '../../../api/lighting';
import { customEffectKey, refreshCustomEffects } from '../../../api/customEffects';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { Button } from '../../common/Button/Button';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { PromptModal } from '../../common/PromptModal/PromptModal';
import { SearchInput } from '../../common/SearchInput/SearchInput';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { isNameTaken } from '../../../lib/nameCollision';
import { CustomEffectsGrid } from '../../../panel/widgets/lighting/studio/CustomEffectsGrid';
import {
  EFFECT_NAME_MAX, deleteEffect, isCodeEffect, renameCodeEffect, useSavedEffects, type SavedCodeEffect,
} from '../../../panel/widgets/lighting/studio/studioLibrary';
import historyStyles from './WingmanHistoryPanel.module.scss';
import styles from './WingmanLightingTab.module.scss';

/**
 * The lighting effects Wingman wrote, last saved first, in the Lighting page's own Custom cards. A click applies the
 * effect and selects it, and the selected one shows Rename and Delete; the hover edit button and + open the chat with
 * a request started.
 */
export function WingmanLightingTab({ gpuAvailable = true, onNew, onEdit }: {
  gpuAvailable?: boolean;
  /** Opens the chat with a new effect's request started. */
  onNew: () => void;
  /** Opens the chat with a request to change this effect started. */
  onEdit: (effect: { name: string }) => void;
}) {
  const { t } = useTranslation();
  const saved = useSavedEffects();
  // Wingman saves effects through the service, which announces every lighting change; the list follows.
  useTopicCallback('lighting', true, () => { void refreshCustomEffects(); });
  const effects = useMemo(() => saved.filter(isCodeEffect), [saved]);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<SavedCodeEffect | null>(null);
  const [deleting, setDeleting] = useState<SavedCodeEffect | null>(null);
  const selected = effects.find(e => e.id === selectedId) ?? null;

  const pick = (key: string) => {
    const id = key.slice(customEffectKey('').length);
    setSelectedId(id);
    void startAnimate(key).catch(() => {});
  };

  return (
    <div className={styles.tab}>
      <SettingsSection title={t('wingman.lighting.catalog.title')} fill flush boxClassName={`${historyStyles.panelBox} ${styles.box}`}>
        <div className={styles.toolbar}>
          <SearchInput className={styles.search} value={query} onChange={setQuery} placeholder={t('lighting.effects.search')} ariaLabel={t('lighting.effects.search')} />
          {selected && (
            <>
              <HoverTooltip body={t('wingman.widgets.rename')}>
                <Button size="sm" icon={<Pencil size={14} aria-hidden />} aria-label={t('wingman.widgets.rename')} onClick={() => setRenaming(selected)} />
              </HoverTooltip>
              <HoverTooltip body={t('lighting.studio.delete')}>
                <Button size="sm" tone="danger" icon={<Trash2 size={14} aria-hidden />} aria-label={t('lighting.studio.delete')} onClick={() => setDeleting(selected)} />
              </HoverTooltip>
            </>
          )}
          <HoverTooltip body={t('wingman.lighting.createNew')}>
            <Button size="sm" icon={<Plus size={14} aria-hidden />} aria-label={t('wingman.lighting.createNew')} onClick={onNew} />
          </HoverTooltip>
        </div>
        {effects.length === 0 ? (
          <div className={styles.empty}>{t('wingman.lighting.list.empty')}</div>
        ) : (
          <div className={styles.grid}>
            <CustomEffectsGrid
              kind="code"
              newestFirst
              noCardDelete
              effect={selected ? customEffectKey(selected.id) : null}
              query={query}
              gpuAvailable={gpuAvailable}
              onSelect={pick}
              onEditCode={onEdit}
            />
          </div>
        )}
      </SettingsSection>
      <PromptModal
        open={renaming !== null}
        title={t('wingman.lighting.rename.title')}
        message={t('lighting.studio.namePlaceholder')}
        initialValue={renaming?.name ?? ''}
        maxLength={EFFECT_NAME_MAX}
        confirmLabel={t('wingman.widgets.rename')}
        validate={value => {
          if (!renaming) return null;
          if (!value.trim()) return t('lighting.studio.nameRequired');
          return isNameTaken(saved.map(s => ({ id: s.id, name: s.name })), value, renaming.id) ? t('lighting.studio.nameTaken') : null;
        }}
        onConfirm={async value => {
          const target = renaming;
          if (!target) return null;
          const error = await renameCodeEffect(target, value.trim());
          if (error) return t('wingman.lighting.rename.failed');
          setRenaming(null);
          return null;
        }}
        onCancel={() => setRenaming(null)}
      />
      <ConfirmModal
        open={deleting !== null}
        title={t('lighting.studio.deleteTitle')}
        message={t('lighting.studio.deleteMessage', { name: deleting?.name ?? '' })}
        confirmLabel={t('lighting.studio.delete')}
        destructive
        onConfirm={() => {
          const target = deleting;
          setDeleting(null);
          if (target) {
            void deleteEffect(target.id);
            setSelectedId(null);
          }
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
