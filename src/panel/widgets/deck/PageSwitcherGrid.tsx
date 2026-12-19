import { useMemo } from 'react';
import { useTranslation } from '../../../lib/i18n';
import { DeckGrid, type DeckSlotState } from './DeckGrid';
import { PANEL_PAGE_ACCENT, categoryColor } from './deckIcons';
import type { PageSwitcherViewKey, PageSwitcherViewPage } from './pageSwitcherView';
import type { DeckSlot } from './types';

const EMPTY_KEYS: readonly PageSwitcherViewKey[] = [];

export interface PageSwitcherGridProps {
  viewPages: readonly PageSwitcherViewPage[];
  switcherPage: number;
  onSwitcherPageChange: (page: number) => void;
  cols: number;
  rows: number;
  showPageNumbers: boolean;
  selectable: boolean;
  selectedIndex?: number;
  onSelectCell?: (cellIndex: number) => void;
  onPressPage: (pageId: string) => void;
}

/**
 * Renders one page of a Page-switcher Deck: one key per panel page in page
 * order, overflow nav keys when pages exceed the grid, and blank space for
 * unused trailing slots.
 */
export function PageSwitcherGrid({
  viewPages,
  switcherPage,
  onSwitcherPageChange,
  cols,
  rows,
  showPageNumbers,
  selectable,
  selectedIndex,
  onSelectCell,
  onPressPage,
}: PageSwitcherGridProps) {
  const { t } = useTranslation();
  const maxPage = Math.max(0, viewPages.length - 1);
  const clampedPage = Math.min(Math.max(0, switcherPage), maxPage);
  const keys = viewPages[clampedPage] ?? EMPTY_KEYS;

  const { slots, slotStates, slotAriaLabels } = useMemo(() => {
    const outSlots: DeckSlot[] = [];
    const outStates: (DeckSlotState | undefined)[] = [];
    const outLabels: (string | undefined)[] = [];
    for (const key of keys) {
      if (key.kind === 'page') {
        const pageLabel = key.page.label || t('panel.page.numbered', { n: key.pageIndex + 1 });
        const slot: DeckSlot = {
          icon: key.page.icon ?? { kind: 'lucide', value: 'Layers' },
          color: PANEL_PAGE_ACCENT,
        };
        if (showPageNumbers) {
          slot.label = String(key.pageIndex + 1);
          slot.title = { show: true, align: 'bottom' };
        }
        outSlots.push(slot);
        outStates.push(key.active ? 'page-active' : 'page-inactive');
        outLabels.push(pageLabel);
      } else if (key.kind === 'navNext') {
        outSlots.push({
          icon: { kind: 'lucide', value: 'ChevronRight' },
          color: categoryColor('navigation'),
          auto: true,
        });
        outStates.push(undefined);
        outLabels.push(t('panel.settings.deck.pageSwitcher.nextPage'));
      } else if (key.kind === 'navPrev') {
        outSlots.push({
          icon: { kind: 'lucide', value: 'ChevronLeft' },
          color: categoryColor('navigation'),
          auto: true,
        });
        outStates.push(undefined);
        outLabels.push(t('panel.settings.deck.pageSwitcher.prevPage'));
      } else {
        outSlots.push({});
        outStates.push(undefined);
        outLabels.push(undefined);
      }
    }
    return { slots: outSlots, slotStates: outStates, slotAriaLabels: outLabels };
  }, [keys, showPageNumbers, t]);

  const handleCell = (index: number) => {
    const key = keys[index];
    if (!key || key.kind === 'blank') return;
    if (key.kind === 'navNext') {
      onSwitcherPageChange(Math.min(clampedPage + 1, maxPage));
      return;
    }
    if (key.kind === 'navPrev') {
      onSwitcherPageChange(Math.max(clampedPage - 1, 0));
      return;
    }
    if (selectable) {
      onSelectCell?.(index);
      return;
    }
    onPressPage(key.page.id);
  };

  return (
    <DeckGrid
      slots={slots}
      cols={cols}
      rows={rows}
      selectable={selectable}
      selectedIndex={selectedIndex}
      slotStates={slotStates}
      slotAriaLabels={slotAriaLabels}
      hideEmptyFrames
      onCell={handleCell}
    />
  );
}
