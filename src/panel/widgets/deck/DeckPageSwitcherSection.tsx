import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronUp, Layers } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { Button } from '../../../components/common/Button/Button';
import { ChipGroup } from '../../../components/common/ChipGroup/ChipGroup';
import { ConfirmModal } from '../../../components/common/ConfirmModal/ConfirmModal';
import { Notice } from '../../../components/common/Notice/Notice';
import { SettingsBlock, SettingsSection } from '../../../components/common/SettingsSection/SettingsSection';
import { SettingRow } from '../../../components/common/SettingRow/SettingRow';
import { usePanelPagesSafe } from '../../engine/PanelPagesContext';
import type { PanelPage, PanelSurface } from '../../types';
import { IconPicker } from '../common/IconPicker';
import { DeckImageMedia } from './DeckImageMedia';
import { DeckKeyInspector } from './DeckKeyInspector';
import { DECK_ICONS, PANEL_PAGE_ACCENT } from './deckIcons';
import { countBoundFolder } from './deckLayout';
import { buildPageSwitcherView, countPageSwitcherExtraKeys } from './pageSwitcherView';
import { resolveTargetView } from './deckTarget';
import { useDeckImage } from './useDeckImage';
import type { UseDeckInstanceResult } from './useDeckInstance';
import type { DeckIcon } from './types';
import styles from './DeckPageSwitcherSection.module.scss';

const EMPTY_PAGES: readonly PanelPage[] = [];

function PageIconBadge({ icon, active }: { icon?: DeckIcon; active: boolean }) {
  const { url, isVideo } = useDeckImage(icon?.kind === 'image' ? icon.value : undefined);
  let inner;
  if (icon?.kind === 'emoji') {
    inner = <span className={styles.pageEmoji}>{icon.value}</span>;
  } else if (icon?.kind === 'lucide') {
    const Comp = DECK_ICONS[icon.value] ?? Layers;
    // eslint-disable-next-line i18next/no-literal-string -- ARIA boolean attribute
    inner = <Comp aria-hidden="true" />;
  } else if (icon?.kind === 'image' && url) {
    inner = <DeckImageMedia url={url} isVideo={isVideo} className={styles.pageThumb} />;
  } else {
    // eslint-disable-next-line i18next/no-literal-string -- ARIA boolean attribute
    inner = <Layers aria-hidden="true" />;
  }
  return (
    <span
      className={styles.pageBadge}
      data-active={active ? 'true' : 'false'}
      style={{ '--deck-page-accent': PANEL_PAGE_ACCENT } as CSSProperties}
    >
      {inner}
    </span>
  );
}

export interface DeckPageSwitcherSectionProps {
  deck: UseDeckInstanceResult;
  instanceGrid: { cols: number; rows: number };
  switcherPage: number;
  onSwitcherPageChange: (page: number) => void;
  folderPath: readonly number[];
  onFolderPathChange: (folderPath: number[]) => void;
  selectedSlot?: number;
  onSelectedSlotChange?: (slot: number) => void;
  surface?: PanelSurface;
  desktopEditor?: boolean;
}

/**
 * Page-switcher Deck settings: lists every panel page in order (per-page icon
 * picker + reorder) and exposes any remaining free keys through the standard
 * DeckKeyInspector bound to the instance's pageSwitcherDeck.
 */
export function DeckPageSwitcherSection({
  deck,
  instanceGrid,
  switcherPage,
  onSwitcherPageChange,
  folderPath,
  onFolderPathChange,
  selectedSlot,
  onSelectedSlotChange,
  surface,
  desktopEditor,
}: DeckPageSwitcherSectionProps) {
  const { t } = useTranslation();
  const panelPages = usePanelPagesSafe();
  const pages: readonly PanelPage[] = panelPages?.pages ?? EMPTY_PAGES;
  const activePageId = panelPages?.activePageId ?? null;
  const target = deck.pageSwitcherTarget;
  const extraSlots = useMemo(() => target?.config.pages[0]?.slots ?? [], [target]);

  const viewPages = useMemo(
    () => buildPageSwitcherView(pages, activePageId, extraSlots, instanceGrid.cols, instanceGrid.rows),
    [pages, activePageId, extraSlots, instanceGrid.cols, instanceGrid.rows],
  );
  const clampedSwitcherPage = Math.min(Math.max(0, switcherPage), Math.max(0, viewPages.length - 1));
  const currentKeys = viewPages[clampedSwitcherPage] ?? [];
  const extraCount = countPageSwitcherExtraKeys(viewPages);
  const inFolder = folderPath.length > 0;

  const [expandedPageId, setExpandedPageId] = useState<string | null>(null);
  const [selectedExtraIndex, setSelectedExtraIndex] = useState(0);
  const [deleteConfirm, setDeleteConfirm] = useState<{ folderPath: readonly number[]; index: number; count: number } | null>(null);

  // Sync clicks made on the live Deck preview tile into this panel's focus.
  const selectionKey = inFolder ? 'folder' : `${clampedSwitcherPage}:${selectedSlot ?? -1}`;
  const [prevSelectionKey, setPrevSelectionKey] = useState(selectionKey);
  if (prevSelectionKey !== selectionKey) {
    setPrevSelectionKey(selectionKey);
    if (!inFolder && selectedSlot !== undefined) {
      const picked = currentKeys[selectedSlot];
      if (picked?.kind === 'page') {
        setExpandedPageId(picked.page.id);
      } else if (picked?.kind === 'extra') {
        setExpandedPageId(null);
        setSelectedExtraIndex(picked.extraIndex);
      }
    }
  }

  const clampedExtraIndex = Math.min(selectedExtraIndex, Math.max(0, extraCount - 1));

  // Locate a panel page's cell inside viewPages so clicking a row highlights it on the live preview.
  const selectPageOnGrid = (pageId: string) => {
    for (let vp = 0; vp < viewPages.length; vp++) {
      const cell = viewPages[vp].findIndex(k => k.kind === 'page' && k.page.id === pageId);
      if (cell >= 0) {
        if (vp !== clampedSwitcherPage) onSwitcherPageChange(vp);
        onSelectedSlotChange?.(cell);
        return;
      }
    }
  };

  // Locate an extra key's cell on the last switcher page so chip clicks sync with the live preview.
  const selectExtraOnGrid = (extraIndex: number) => {
    setSelectedExtraIndex(extraIndex);
    setExpandedPageId(null);
    const lastVp = viewPages.length - 1;
    const cell = viewPages[lastVp]?.findIndex(k => k.kind === 'extra' && k.extraIndex === extraIndex) ?? -1;
    if (cell >= 0) {
      if (lastVp !== clampedSwitcherPage) onSwitcherPageChange(lastVp);
      onSelectedSlotChange?.(cell);
    }
  };

  const extraOptions = useMemo(() => {
    const lastKeys = viewPages[viewPages.length - 1] ?? [];
    const out: { key: string; label: string }[] = [];
    for (let i = 0; i < lastKeys.length; i++) {
      const k = lastKeys[i];
      if (k.kind !== 'extra') continue;
      out.push({
        key: String(k.extraIndex),
        label: k.slot.label?.trim() || t('panel.settings.deck.pageSwitcher.extraKeyLabel', { n: i + 1 }),
      });
    }
    return out;
  }, [viewPages, t]);

  const requestDelete = (fp: readonly number[], index: number) => {
    if (!target) return;
    const slots = resolveTargetView(target, 0, fp) ?? [];
    const folder = slots[index]?.folder;
    const count = folder ? countBoundFolder(folder) : 0;
    if (count > 0) setDeleteConfirm({ folderPath: fp, index, count });
    else target.updateSlot(0, fp, index, {});
  };

  if (inFolder && target) {
    const onBack = () => {
      onFolderPathChange(folderPath.slice(0, -1));
      onSelectedSlotChange?.(0);
    };
    return (
      <div className={styles.root}>
        <SettingsBlock>
          <div className={styles.breadcrumb}>
            <button type="button" onClick={onBack}>
              <ChevronLeft size={14} aria-hidden /> {t('panel.settings.deck.back')}
            </button>
          </div>
        </SettingsBlock>
        <DeckKeyInspector
          target={target}
          page={0}
          folderPath={folderPath}
          onFolderPathChange={onFolderPathChange}
          selectedSlot={selectedSlot}
          onSelectedSlotChange={onSelectedSlotChange}
          surface={surface}
          desktopEditor={desktopEditor}
          onDeleteSlot={() => requestDelete(folderPath, selectedSlot ?? 0)}
        />
        <ConfirmModal
          open={!!deleteConfirm}
          title={t('panel.settings.deck.deleteFolder.title')}
          message={t('panel.settings.deck.deleteFolder.body', { count: deleteConfirm?.count ?? 0 })}
          destructive
          onConfirm={() => {
            if (deleteConfirm) target.updateSlot(0, deleteConfirm.folderPath, deleteConfirm.index, {});
            setDeleteConfirm(null);
          }}
          onCancel={() => setDeleteConfirm(null)}
        />
      </div>
    );
  }

  return (
    <div className={styles.root}>
      <SettingsSection
        title={t('panel.settings.deck.pageSwitcher.pagesTitle')}
        description={t('panel.settings.deck.mode.pageSwitcherDescription')}
      >
        <div className={styles.pageList}>
          {pages.map((page, idx) => {
            const label = page.label || t('panel.page.numbered', { n: idx + 1 });
            const expanded = expandedPageId === page.id;
            return (
              <div key={page.id} className={styles.pageItem}>
                <div className={styles.pageRow}>
                  <button
                    type="button"
                    className={styles.pageMain}
                    onClick={() => {
                      setExpandedPageId(expanded ? null : page.id);
                      selectPageOnGrid(page.id);
                    }}
                  >
                    <PageIconBadge icon={page.icon} active={page.id === activePageId} />
                    <span className={styles.pageName}>{label}</span>
                  </button>
                  <div className={styles.pageActions}>
                    {pages.length > 1 && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          tone="ghost"
                          icon={<ArrowUp size={14} aria-hidden />}
                          aria-label={t('panel.settings.deck.pageSwitcher.moveUp', { name: label })}
                          disabled={idx === 0}
                          onClick={() => panelPages?.reorderPages(idx, idx - 1)}
                        />
                        <Button
                          type="button"
                          size="sm"
                          tone="ghost"
                          icon={<ArrowDown size={14} aria-hidden />}
                          aria-label={t('panel.settings.deck.pageSwitcher.moveDown', { name: label })}
                          disabled={idx === pages.length - 1}
                          onClick={() => panelPages?.reorderPages(idx, idx + 1)}
                        />
                      </>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      tone="ghost"
                      icon={expanded ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
                      aria-label={t('panel.settings.deck.pageSwitcher.editIcon', { name: label })}
                      aria-expanded={expanded}
                      onClick={() => {
                        setExpandedPageId(expanded ? null : page.id);
                        selectPageOnGrid(page.id);
                      }}
                    >
                      {t('panel.settings.icon')}
                    </Button>
                  </div>
                </div>
                {expanded && (
                  <div className={styles.iconPickerWrap}>
                    <IconPicker
                      key={page.id}
                      value={page.icon}
                      onChange={icon => panelPages?.setPageIcon(page.id, icon)}
                      surface={surface}
                      desktopEditor={desktopEditor}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection
        title={t('panel.settings.deck.pageSwitcher.extraKeysTitle')}
        description={extraCount > 0 ? t('panel.settings.deck.pageSwitcher.extraKeysDescription') : undefined}
      >
        {extraCount === 0 ? (
          <Notice tone="info">{t('panel.settings.deck.pageSwitcher.noExtraKeys')}</Notice>
        ) : (
          <SettingRow label={t('panel.settings.deck.pageSwitcher.selectExtraKey')} wrapControl stackOnNarrow>
            <ChipGroup
              wrap
              ariaLabel={t('panel.settings.deck.pageSwitcher.selectExtraKey')}
              activeKey={String(clampedExtraIndex)}
              options={extraOptions}
              onChange={key => selectExtraOnGrid(Number(key))}
            />
          </SettingRow>
        )}
      </SettingsSection>

      {extraCount > 0 && target && (
        <DeckKeyInspector
          target={target}
          page={0}
          folderPath={[]}
          onFolderPathChange={onFolderPathChange}
          selectedSlot={clampedExtraIndex}
          onSelectedSlotChange={next => selectExtraOnGrid(next)}
          surface={surface}
          desktopEditor={desktopEditor}
          onDeleteSlot={() => requestDelete([], clampedExtraIndex)}
        />
      )}

      <ConfirmModal
        open={!!deleteConfirm}
        title={t('panel.settings.deck.deleteFolder.title')}
        message={t('panel.settings.deck.deleteFolder.body', { count: deleteConfirm?.count ?? 0 })}
        destructive
        onConfirm={() => {
          if (deleteConfirm && target) target.updateSlot(0, deleteConfirm.folderPath, deleteConfirm.index, {});
          setDeleteConfirm(null);
        }}
        onCancel={() => setDeleteConfirm(null)}
      />
    </div>
  );
}
