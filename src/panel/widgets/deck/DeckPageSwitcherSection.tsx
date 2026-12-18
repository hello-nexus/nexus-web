import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Layers } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { Button } from '../../../components/common/Button/Button';
import { SettingsSection } from '../../../components/common/SettingsSection/SettingsSection';
import { SettingToggle } from '../../../components/common/SettingRow/SettingRow';
import { usePanelPagesSafe } from '../../engine/PanelPagesContext';
import type { PanelPage, PanelSurface } from '../../types';
import { IconPicker } from '../common/IconPicker';
import { DeckImageMedia } from './DeckImageMedia';
import { DECK_ICONS, PANEL_PAGE_ACCENT } from './deckIcons';
import { buildPageSwitcherView } from './pageSwitcherView';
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
  selectedSlot?: number;
  onSelectedSlotChange?: (slot: number) => void;
  surface?: PanelSurface;
  desktopEditor?: boolean;
}

/**
 * Page-switcher Deck settings: lists every panel page in order for swapping
 * icons and reordering pages, plus a toggle for showing page numbers on keys.
 */
export function DeckPageSwitcherSection({
  deck,
  instanceGrid,
  switcherPage,
  onSwitcherPageChange,
  selectedSlot,
  onSelectedSlotChange,
  surface,
  desktopEditor,
}: DeckPageSwitcherSectionProps) {
  const { t } = useTranslation();
  const panelPages = usePanelPagesSafe();
  const pages: readonly PanelPage[] = panelPages?.pages ?? EMPTY_PAGES;
  const activePageId = panelPages?.activePageId ?? null;
  const showPageNumbers = deck.instance?.showPageNumbers ?? true;

  const viewPages = useMemo(
    () => buildPageSwitcherView(pages, activePageId, instanceGrid.cols, instanceGrid.rows),
    [pages, activePageId, instanceGrid.cols, instanceGrid.rows],
  );
  const clampedSwitcherPage = Math.min(Math.max(0, switcherPage), Math.max(0, viewPages.length - 1));
  const currentKeys = viewPages[clampedSwitcherPage] ?? [];

  const [expandedPageId, setExpandedPageId] = useState<string | null>(null);

  // Sync clicks made on the live Deck preview tile into this panel's expanded page row.
  const selectionKey = `${clampedSwitcherPage}:${selectedSlot ?? -1}`;
  const [prevSelectionKey, setPrevSelectionKey] = useState(selectionKey);
  if (prevSelectionKey !== selectionKey) {
    setPrevSelectionKey(selectionKey);
    if (selectedSlot !== undefined) {
      const picked = currentKeys[selectedSlot];
      if (picked?.kind === 'page') {
        setExpandedPageId(picked.page.id);
      }
    }
  }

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

  return (
    <div className={styles.root}>
      <SettingsSection
        title={t('panel.settings.deck.pageSwitcher.pagesTitle')}
        description={t('panel.settings.deck.mode.pageSwitcherDescription')}
      >
        <SettingToggle
          label={t('panel.settings.deck.pageSwitcher.showNumbers')}
          description={t('panel.settings.deck.pageSwitcher.showNumbersHint')}
          checked={showPageNumbers}
          onChange={deck.setShowPageNumbers}
        />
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
    </div>
  );
}
