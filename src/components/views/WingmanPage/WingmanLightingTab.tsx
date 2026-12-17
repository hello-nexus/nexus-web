import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { invalidateShaderSource } from '../../../api/lighting';
import { customEffectId, customEffectKey, customEffectsLoaded, refreshCustomEffects, useCustomEffects } from '../../../api/customEffects';
import { useAudioState } from '../../../hooks/useAudioState';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import type { EffectState } from '../../../types/lighting';
import { Button } from '../../common/Button/Button';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { PromptModal } from '../../common/PromptModal/PromptModal';
import { SearchInput } from '../../common/SearchInput/SearchInput';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { useToastSafe } from '../../common/Toast/Toast';
import { isNameTaken } from '../../../lib/nameCollision';
import { CustomEffectsGrid } from '../../../panel/widgets/lighting/studio/CustomEffectsGrid';
import { StudioPreview } from '../../../panel/widgets/lighting/studio/StudioPreview';
import {
  EFFECT_NAME_MAX, isCodeEffect, renameCodeEffect, useSavedEffects, type SavedCodeEffect,
} from '../../../panel/widgets/lighting/studio/studioLibrary';
import { DEFAULT_PREVIEW_CHROME, previewStageHeight } from './widgetsWorkspace';
import { useObservedRef } from './WingmanWidgetsTab';
import { applyLightingEffect, codeEffectState, orderEffects } from './lightingWorkspace';
import historyStyles from './WingmanHistoryPanel.module.scss';
import widgetStyles from './WingmanWidgetsTab.module.scss';
import styles from './WingmanLightingTab.module.scss';

/**
 * The lighting effects Wingman wrote, newest first, and which one the pinned preview and composer act on.
 * An effect created or updated during the session takes the selection; with none picked, the newest is selected.
 */
export function useLightingWorkspace(enabled: boolean) {
  const rawEntries = useCustomEffects(enabled);
  const saved = useSavedEffects(enabled);
  // Refetch on returning to the tab or reconnecting online so edits/deletes made elsewhere are picked up.
  useEffect(() => {
    if (enabled) void refreshCustomEffects();
  }, [enabled]);
  // Wingman saves effects through the service, which announces every lighting change; the list follows.
  useTopicCallback('lighting', enabled, () => { void refreshCustomEffects(); });
  const codeEffects = useMemo(() => saved.filter(isCodeEffect), [saved]);
  const fragHashById = useMemo(() => new Map(rawEntries.map(e => [e.id, e.fragHash])), [rawEntries]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createNew, setCreateNew] = useState(false);
  const [touched, setTouched] = useState<string[]>([]);

  const seenRef = useRef<Map<string, { updatedAt: number; fragHash?: string }>>(new Map());
  const notifiedWrittenRef = useRef<Set<string>>(new Set());
  const baselineReadyRef = useRef(false);
  useEffect(() => {
    if (!enabled) {
      baselineReadyRef.current = false;
      return;
    }
    const prev = seenRef.current;
    const next = new Map<string, { updatedAt: number; fragHash?: string }>();
    let newestAdded: SavedCodeEffect | null = null;
    for (const item of codeEffects) {
      const fragHash = fragHashById.get(item.id);
      next.set(item.id, { updatedAt: item.updatedAt, fragHash });
      const old = prev.get(item.id);
      if (old !== undefined) {
        // Prefer server-computed fragHash (unchanged across name-only renames in any window and immune to WS timing);
        // fall back to updatedAt when talking to an older service that omits fragHash.
        const shaderChanged = fragHash !== undefined && old.fragHash !== undefined
          ? fragHash !== old.fragHash
          : item.updatedAt > old.updatedAt;
        if (shaderChanged) {
          invalidateShaderSource(customEffectKey(item.id));
        }
      } else if (notifiedWrittenRef.current.has(item.id)) {
        notifiedWrittenRef.current.delete(item.id);
      } else if (baselineReadyRef.current && (!newestAdded || item.updatedAt > newestAdded.updatedAt)) {
        newestAdded = item;
      }
    }
    seenRef.current = next;
    if (!baselineReadyRef.current) {
      if (customEffectsLoaded()) baselineReadyRef.current = true;
      return;
    }
    if (newestAdded) {
      const addedId = newestAdded.id;
      setSelectedId(addedId);
      setCreateNew(false);
      setTouched(cur => [addedId, ...cur.filter(id => id !== addedId)]);
    }
  }, [enabled, codeEffects, fragHashById]);

  const effects = useMemo(() => orderEffects(codeEffects, touched), [codeEffects, touched]);
  // Pressing + leaves no effect selected, so the preview shows its empty state and the composer asks for a new one.
  const selected = createNew ? null : effects.find(e => e.id === selectedId) ?? effects[0] ?? null;
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selected?.id ?? null;
  const selectedAudio = selected ? rawEntries.find(e => e.id === selected.id)?.audio === true : false;

  const [columnHeight, setColumnHeight] = useState(0);
  const columnRef = useObservedRef(useCallback((el: HTMLElement) => setColumnHeight(el.clientHeight), []));
  const [chrome, setChrome] = useState(DEFAULT_PREVIEW_CHROME);
  const previewBlockRef = useObservedRef(useCallback((el: HTMLElement) => {
    const stage = el.querySelector<HTMLElement>('[data-preview-stage]');
    if (stage) setChrome(el.offsetHeight - stage.offsetHeight);
  }, []));
  const stageHeight = previewStageHeight('2x2', columnHeight, chrome);

  const select = useCallback((id: string) => { setSelectedId(id); setCreateNew(false); }, []);
  const startNew = useCallback(() => { setCreateNew(true); }, []);
  const notifyWritten = useCallback((focusId: string, allWrittenIds?: readonly string[]) => {
    // Remember every id written by this turn so a delayed list refresh cannot steal selection to another effect saved in the same turn.
    for (const written of allWrittenIds ?? [focusId]) {
      if (!seenRef.current.has(written)) notifiedWrittenRef.current.add(written);
    }
    setSelectedId(focusId);
    setCreateNew(false);
    setTouched(cur => [focusId, ...cur.filter(x => x !== focusId)]);
  }, []);
  const handleDeleted = useCallback((deletedId: string, nextId: string | null) => {
    setTouched(cur => cur.filter(id => id !== deletedId));
    if (selectedIdRef.current === deletedId) setSelectedId(nextId);
  }, []);

  return {
    saved,
    effects,
    effectsLoaded: customEffectsLoaded(),
    selected,
    selectedAudio,
    /** The effect the composer asks changes to; null asks for a new one. */
    changing: selected,
    stageHeight,
    columnRef,
    previewBlockRef,
    select,
    startNew,
    notifyWritten,
    handleDeleted,
  };
}

type LightingWorkspace = ReturnType<typeof useLightingWorkspace>;

/** The "Apply" control right after the "Preview" label, shown while an effect is selected. */
export function WingmanLightingApplyButton({ workspace }: { workspace: LightingWorkspace }) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const target = workspace.selected;
  if (!target) return null;
  const apply = async () => {
    const ok = await applyLightingEffect(customEffectKey(target.id)).catch(() => false);
    if (!ok) push({ title: t('wingman.lighting.applyFailed') });
  };
  return (
    <Button size="sm" tone="accent" onClick={() => { void apply(); }}>
      {t('wingman.lighting.apply')}
    </Button>
  );
}

/** The selected lighting effect rendered live through the shared Studio shader preview, pinned above the chat. */
export function WingmanLightingPreviewPane({ workspace }: { workspace: LightingWorkspace }) {
  const { t } = useTranslation();
  const { selected, selectedAudio, stageHeight } = workspace;
  const stateRef = useRef<EffectState | null>(selected ? codeEffectState(selected) : null);
  useLayoutEffect(() => {
    stateRef.current = selected ? codeEffectState(selected) : null;
  }, [selected]);
  const audioRef = useAudioState(selected !== null && selectedAudio);

  return (
    <div className={widgetStyles.previewPane}>
      <div
        className={widgetStyles.previewStage}
        style={{ height: stageHeight }}
        data-preview-stage
        role="region"
        aria-label={selected ? t('wingman.lighting.preview.label', { name: selected.name }) : t('wingman.lighting.preview.empty')}
      >
        {selected ? (
          <StudioPreview
            effectKey={customEffectKey(selected.id)}
            stateRef={stateRef}
            audioRef={selectedAudio ? audioRef : undefined}
            className={styles.previewFrame}
          />
        ) : (
          <EmptyState title={t('wingman.lighting.preview.empty')} compact />
        )}
      </div>
    </div>
  );
}

interface WingmanLightingListProps {
  workspace: LightingWorkspace;
  gpuAvailable?: boolean;
  onSelect: (id: string) => void;
  /** Starts a new lighting effect: nothing selected, the composer asks for a fresh one. */
  onNew: () => void;
}

/** Lighting effects Wingman wrote, newest first, in the Lighting page's Custom cards with hover rename and delete. */
export function WingmanLightingList({ workspace, gpuAvailable = true, onSelect, onNew }: WingmanLightingListProps) {
  const { t } = useTranslation();
  const { saved, effects, selected, handleDeleted } = workspace;
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<SavedCodeEffect | null>(null);

  return (
    <SettingsSection title={t('wingman.lighting.catalog.title')} fill flush boxClassName={historyStyles.panelBox}>
      <div className={styles.catalog}>
        <div className={styles.toolbar}>
          <SearchInput className={styles.search} value={query} onChange={setQuery} placeholder={t('lighting.effects.search')} ariaLabel={t('lighting.effects.search')} />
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
              items={effects}
              effect={selected ? customEffectKey(selected.id) : null}
              query={query}
              gpuAvailable={gpuAvailable}
              onSelect={(key) => onSelect(customEffectId(key))}
              onRename={(effect) => { if (isCodeEffect(effect)) setRenaming(effect); }}
              renameAriaLabel={t('wingman.widgets.rename')}
              onDeleted={handleDeleted}
            />
          </div>
        )}
      </div>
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
          const result = await renameCodeEffect(target, value.trim());
          if (result.kind === 'taken') return t('lighting.studio.nameTaken');
          if (result.kind === 'failed') return t('wingman.lighting.rename.failed');
          setRenaming(null);
          return null;
        }}
        onCancel={() => setRenaming(null)}
      />
    </SettingsSection>
  );
}
