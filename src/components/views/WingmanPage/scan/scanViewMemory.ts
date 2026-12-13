import type { ScanFilter } from './scanUtils';

export interface ScanViewMemory {
  view: 'findings' | 'marked' | 'changes';
  filter: ScanFilter | null;
  scrollTop: number;
}

let remembered: ScanViewMemory | null = null;

/** Where the user left the Scan tab, kept for the session so Back from the chat lands on the same view, chip and scroll. */
export const readScanView = (): ScanViewMemory | null => remembered;
export const writeScanView = (next: ScanViewMemory): void => { remembered = next; };
export const clearScanView = (): void => { remembered = null; };

/** The nearest ancestor that scrolls, which is what holds the position the user left. */
export function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let node = el; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}
