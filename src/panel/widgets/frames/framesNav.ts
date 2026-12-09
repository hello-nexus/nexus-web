// Cross-tree bridge for jumping into the Frames app's game detail from
// another page (the Steam page's own FPS chip) - mirrors deckMonitoringNav's
// window-event bridge, since neither page has direct router access to the
// other. The desktop dashboard registers the listener; a surface that never
// registers one makes requestOpenFramesGame a no-op.
const NAV_EVENT = 'nexus-open-frames-game';

export function onOpenFramesGame(handler: (gameKey: string) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<string>).detail);
  window.addEventListener(NAV_EVENT, listener);
  return () => window.removeEventListener(NAV_EVENT, listener);
}

export function requestOpenFramesGame(gameKey: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: gameKey }));
}

export type FramesTab = 'history' | 'discover';

/**
 * Maps the page's raw tab string to the active tab plus a deep-linked game.
 * The retired 'reports' tab (Session Reports, now Session Captures inside
 * Frame Captures) resolves to History so old links keep landing somewhere.
 * Any other value is a gameKey.
 */
export function resolveFramesTab(tab: string | null): { activeTab: FramesTab; selectedGameKey: string | null } {
  if (tab === 'discover') return { activeTab: 'discover', selectedGameKey: null };
  if (!tab || tab === 'history' || tab === 'reports') return { activeTab: 'history', selectedGameKey: null };
  return { activeTab: 'history', selectedGameKey: tab };
}
