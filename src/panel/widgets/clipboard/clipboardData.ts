import type { ClipboardHistoryItem } from '../../../api/clipboardHistory';
import { parseWidgetSizeSpan } from '../../types';
import type { PanelWidgetSize } from '../../types';

export const MAX_CLIPBOARD_ITEMS = 10;

export type UnavailableReason = 'files' | 'imageTooLarge' | 'generic';

// Rows held per pair of grid rows of tile height.
const ROWS_PER_TWO_GRID_ROWS = 3;
// A size that does not parse is treated as the default tile.
const FALLBACK_GRID_ROWS = 4;
const FALLBACK_GRID_COLS = 4;
// A tile at most this many grid columns wide is compact.
const COMPACT_MAX_COLS = 2;

/** How many one-line rows a tile of this size holds, from its grid rows alone, never above the history max. */
export function clipboardRowCap(size: PanelWidgetSize): number {
  const gridRows = parseWidgetSizeSpan(size)?.rows ?? FALLBACK_GRID_ROWS;
  return Math.min(MAX_CLIPBOARD_ITEMS, Math.floor((gridRows * ROWS_PER_TWO_GRID_ROWS) / 2));
}

/** Narrow tiles leave out the per-item remove button and the time. */
export function isCompactSize(size: PanelWidgetSize): boolean {
  return (parseWidgetSizeSpan(size)?.cols ?? FALLBACK_GRID_COLS) <= COMPACT_MAX_COLS;
}

/** The service answers newest first (a copied item moves to the top); only the tile's row cap is applied here. */
export function visibleItems(items: ClipboardHistoryItem[], cap: number = MAX_CLIPBOARD_ITEMS): ClipboardHistoryItem[] {
  return items.slice(0, cap);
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
