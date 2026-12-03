import { useSyncExternalStore } from 'react';
import type { PerfOverlayState } from '../../../api/perfOverlay';

export type NumberDraftKey = 'scalePercent' | 'offsetX' | 'offsetY' | 'plateOpacity';
export type ColorDraftKey = 'valueColor' | 'labelColor' | 'plateColor';
/** An item's own color: `item:` followed by its catalog id. */
export type ItemColorDraftKey = `item:${string}`;
export type DraftKey = NumberDraftKey | ColorDraftKey | ItemColorDraftKey;
export type Drafts = Readonly<Partial<Record<string, number | string>>>;

export const itemColorDraftKey = (id: string): ItemColorDraftKey => `item:${id}`;

/**
 * Control values mid-gesture (a slider drag, a color drag), held outside React state so a drag frame re-renders
 * only the control and the preview that subscribe, not the modal around them. Every snapshot is a fresh object,
 * so a subscriber re-renders exactly when a draft changed.
 */
export class PerfOverlayDrafts {
  private drafts: Drafts = {};
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): Drafts => this.drafts;

  set(key: DraftKey, value: number | string): void {
    this.drafts = { ...this.drafts, [key]: value };
    this.emit();
  }

  clear(key: DraftKey): void {
    if (!(key in this.drafts)) return;
    const next = { ...this.drafts };
    delete next[key];
    this.drafts = next;
    this.emit();
  }

  clearAll(): void {
    if (Object.keys(this.drafts).length === 0) return;
    this.drafts = {};
    this.emit();
  }

  private emit(): void {
    this.listeners.forEach(l => l());
  }
}

export function useDrafts(store: PerfOverlayDrafts): Drafts {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

const ITEM_PREFIX = 'item:';

/** The state with every draft laid over it, so a preview shows a gesture before the service hears of it. */
export function applyDrafts(state: PerfOverlayState, drafts: Drafts): PerfOverlayState {
  const keys = Object.keys(drafts);
  if (keys.length === 0) return state;
  const next: PerfOverlayState = { ...state };
  const items = state.items.map(i => ({ ...i }));
  let itemsTouched = false;
  const writable = next as unknown as Record<string, number | string>;
  for (const key of keys) {
    const value = drafts[key];
    if (value === undefined) continue;
    if (key.startsWith(ITEM_PREFIX)) {
      const item = items.find(i => i.id === key.slice(ITEM_PREFIX.length));
      if (item && typeof value === 'string') { item.color = value; itemsTouched = true; }
    } else {
      writable[key] = value;
    }
  }
  if (itemsTouched) next.items = items;
  return next;
}

