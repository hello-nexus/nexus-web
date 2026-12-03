import { useSyncExternalStore } from 'react';

export type DraftKey = 'scalePercent' | 'offsetX' | 'offsetY' | 'plateOpacity';
export type Drafts = Readonly<Partial<Record<DraftKey, number>>>;

/**
 * Slider values mid-gesture, held outside React state so a drag frame re-renders only the slider and the
 * preview that subscribe, not the modal around them. Every snapshot is a fresh object, so a subscriber
 * re-renders exactly when a draft changed.
 */
export class PerfOverlayDrafts {
  private drafts: Drafts = {};
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): Drafts => this.drafts;

  set(key: DraftKey, value: number): void {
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
