import type { ClipboardHistoryItem } from '../../../api/clipboardHistory';

export const MAX_CLIPBOARD_ITEMS = 10;

export type UnavailableReason = 'files' | 'imageTooLarge' | 'generic';

/** The service answers newest first (a copied item moves to the top); only the cap is applied here. */
export function visibleItems(items: ClipboardHistoryItem[]): ClipboardHistoryItem[] {
  return items.slice(0, MAX_CLIPBOARD_ITEMS);
}

/** Why a row cannot be tapped, or null when it can. */
export function unavailableReason(item: ClipboardHistoryItem): UnavailableReason | null {
  if (item.available) return null;
  if (item.kind === 'image' && item.image?.tooLarge) return 'imageTooLarge';
  if (item.kind === 'files' && item.files?.some(f => !f.exists)) return 'files';
  return 'generic';
}

export interface FilesSummary {
  name: string;
  more: number;
}

export function summarizeFiles(item: ClipboardHistoryItem): FilesSummary {
  const files = item.files ?? [];
  return { name: files[0]?.name ?? '', more: Math.max(0, files.length - 1) };
}

const COPY_ERROR_KEYS: Record<string, string> = {
  tooLarge: 'panel.widget.clipboard.copyError.tooLarge',
  missingFiles: 'panel.widget.clipboard.copyError.missingFiles',
  notFound: 'panel.widget.clipboard.copyError.notFound',
};

/** Translation key for a refused copy's service code; unknown or absent codes fall back to the generic one. */
export function copyErrorKey(code: string | null): string {
  return (code && COPY_ERROR_KEYS[code]) || 'panel.widget.clipboard.copyFailed';
}
