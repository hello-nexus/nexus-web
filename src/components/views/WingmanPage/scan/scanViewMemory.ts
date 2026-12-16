import type { ScanFilter } from './scanUtils';

export interface ScanViewMemory {
  view: 'findings' | 'marked' | 'changes';
  filter: ScanFilter | null;
  scrollTop: number;
  /** The scan the view was left on: a newer scan makes the remembered chip and scroll stale. */
  lastScanUtcMs: number;
}

let remembered: ScanViewMemory | null = null;

/** Where the user left the Scan tab, kept for the session so Back from the chat lands on the same view, chip and scroll. */
export const readScanView = (): ScanViewMemory | null => remembered;
export const writeScanView = (next: ScanViewMemory): void => { remembered = next; };
export const clearScanView = (): void => { remembered = null; };

let intent: 'cleanup' | 'new' | null = null;
/** Opening Scan from a Home section asks for its Clean up or New chip; the next Scan tab takes it, and it beats the remembered view. */
export const requestScanIntent = (next: 'cleanup' | 'new'): void => { intent = next; };
export const peekScanIntent = (): 'cleanup' | 'new' | null => intent;
export const clearScanIntent = (): void => { intent = null; };

/** The nearest ancestor that scrolls, which is what holds the position the user left. */
export function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let node = el; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}
