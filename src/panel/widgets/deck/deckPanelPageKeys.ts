import type { DeckAction, DeckConfig, DeckSlot } from './types';

// Within one Deck (preset), two keys never go to the same panel page. An empty
// pageId is a key with no page chosen yet ("Choose a page"), which does nothing.

export interface DeckKeyLocation {
  page: number;
  folderPath: readonly number[];
  slot: number;
}

/** The panel page a key goes to, or null for a step key or a key with no page chosen; `ownPanelId` names the panel showing the Deck, the same panel as no deviceId. */
export function panelPageTarget(action: DeckAction | undefined, ownPanelId?: string): string | null {
  if (action?.type !== 'panelPage' || action.op !== 'goto' || !action.pageId) return null;
  const deviceId = action.deviceId && action.deviceId !== ownPanelId ? action.deviceId : '';
  return `${deviceId}\n${action.pageId}`;
}

// A key is visited before the keys inside its folder, the same order the service's DeckPanelPageTargets keeps.
export function forEachDeckKey(config: DeckConfig, visit: (slot: DeckSlot, at: DeckKeyLocation) => void): void {
  const walk = (slots: readonly (DeckSlot | undefined)[], page: number, folderPath: readonly number[]) => {
    slots.forEach((slot, i) => {
      if (!slot) return;
      visit(slot, { page, folderPath, slot: i });
      if (slot.folder) walk(slot.folder.slots, page, [...folderPath, i]);
    });
  };
  config.pages.forEach((p, page) => walk(p.slots, page, []));
}

export function sameDeckKey(a: DeckKeyLocation, b: DeckKeyLocation): boolean {
  return a.page === b.page && a.slot === b.slot && a.folderPath.length === b.folderPath.length
    && a.folderPath.every((v, i) => v === b.folderPath[i]);
}

/** The other key on this Deck that already goes to `target`, if any. */
export function panelPageOwner(config: DeckConfig, target: string, except: DeckKeyLocation, ownPanelId?: string): { slot: DeckSlot; at: DeckKeyLocation } | null {
  let owner: { slot: DeckSlot; at: DeckKeyLocation } | null = null;
  forEachDeckKey(config, (slot, at) => {
    if (!owner && !sameDeckKey(at, except) && panelPageTarget(slot.action, ownPanelId) === target) owner = { slot, at };
  });
  return owner;
}

/** A key written over another key's page gets no page instead, so a write never makes a second key on one page. */
export function withoutTakenPanelPage(config: DeckConfig, at: DeckKeyLocation, slot: DeckSlot): DeckSlot {
  const target = panelPageTarget(slot.action);
  if (!target || slot.action?.type !== 'panelPage' || !panelPageOwner(config, target, at)) return slot;
  return { ...slot, action: { ...slot.action, pageId: '' } };
}

export function deckSlotAt(config: DeckConfig, at: DeckKeyLocation): DeckSlot | undefined {
  let slots: readonly (DeckSlot | undefined)[] | undefined = config.pages[at.page]?.slots;
  for (const i of at.folderPath) slots = slots?.[i]?.folder?.slots;
  return slots?.[at.slot];
}
