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
  selectable: boolean;
  selectedIndex?: number;
  /** Transforms an extra slot for run-mode display (e.g. live toggle branch icon/color). */
  decorateExtraSlot?: (slot: DeckSlot, extraIndex: number) => DeckSlot;
  onSelectCell?: (cellIndex: number) => void;
  onPressPage: (pageId: string) => void;
  onPressExtra: (extraIndex: number, slot: DeckSlot) => void;
}

/**
 * Renders one page of a Page-switcher Deck by projecting its auto-filled page
 * keys, overflow nav keys, and remaining user extra keys straight into
 * DeckGrid for full visual and sizing parity with custom Deck widgets.
 */
export function PageSwitcherGrid({
  viewPages,
  switcherPage,
  onSwitcherPageChange,
  cols,
  rows,
  selectable,
  selectedIndex,
  decorateExtraSlot,
  onSelectCell,
  onPressPage,
  onPressExtra,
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
        outSlots.push(key.page.icon
          ? { icon: key.page.icon, color: PANEL_PAGE_ACCENT }
          : {
              icon: { kind: 'lucide', value: 'Layers' },
              color: PANEL_PAGE_ACCENT,
              label: key.page.label || String(key.pageIndex + 1),
              title: { show: true, align: 'bottom' },
            });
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
        outSlots.push(decorateExtraSlot ? decorateExtraSlot(key.slot, key.extraIndex) : key.slot);
        outStates.push(undefined);
        outLabels.push(key.slot.label || undefined);
      }
    }
    return { slots: outSlots, slotStates: outStates, slotAriaLabels: outLabels };
  }, [keys, decorateExtraSlot, t]);

  const handleCell = (index: number) => {
    const key = keys[index];
    if (!key) return;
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
    if (key.kind === 'page') {
      onPressPage(key.page.id);
      return;
    }
    onPressExtra(key.extraIndex, key.slot);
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
      onCell={handleCell}
    />
  );
}
