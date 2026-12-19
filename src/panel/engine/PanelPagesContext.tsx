import { createContext, useContext } from 'react';
import type { PanelPage } from '../types';
import type { DeckIcon } from '../widgets/deck/types';

export interface PanelPagesContextValue {
  deviceId: string | null;
  pages: readonly PanelPage[];
  activePageId: string;
  goToPageId: (pageId: string) => void;
  stepPage: (delta: 1 | -1) => void;
  setPageIcon: (pageId: string, icon: DeckIcon | undefined) => void;
  reorderPages: (fromIndex: number, toIndex: number) => void;
}

const PanelPagesContext = createContext<PanelPagesContextValue | null>(null);

export const PanelPagesProvider = PanelPagesContext.Provider;

/** Returns the enclosing panel's page state and controls, or null on a surface with a single page. */
export function usePanelPagesSafe(): PanelPagesContextValue | null {
  return useContext(PanelPagesContext);
}
