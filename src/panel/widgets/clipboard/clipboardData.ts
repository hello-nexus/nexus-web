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

/** How many rows a tile of this size holds, from its grid rows alone, never above the history max. */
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

/** What a row's dim second line adds that its main line lacks. */
export type ClipboardDetail =
  | { kind: 'chars' | 'lines' | 'files' | 'images'; count: number }
  | { kind: 'dimensions'; width: number; height: number }
  | { kind: 'domain'; host: string };

// Text this long or longer counts its characters on the second line.
export const LONG_TEXT_CHARS = 40;
const LINK_RE = /^https?:\/\/\S+$/i;
const IMAGE_FILE_RE = /\.(png|jpe?g|gif|webp|bmp|tiff?|heic|heif|avif|svg|ico)$/i;

/** The second-line detail, or null when the main line already says everything (short text, a single file). */
export function clipboardDetail(item: ClipboardHistoryItem): ClipboardDetail | null {
  if (item.kind === 'image') return item.image ? { kind: 'dimensions', width: item.image.width, height: item.image.height } : null;
  if (item.kind === 'files') {
    const files = item.files ?? [];
    if (files.length < 2) return null;
    return { kind: files.every(f => IMAGE_FILE_RE.test(f.name)) ? 'images' : 'files', count: files.length };
  }
  const text = item.text ?? '';
  const trimmed = text.trim();
  if (LINK_RE.test(trimmed)) {
    try {
      return { kind: 'domain', host: new URL(trimmed).hostname.replace(/^www\./i, '') };
    } catch {
      return null;
    }
  }
  const chars = item.charCount ?? text.length;
  // The service sends only a leading preview of long text, so lines are counted only when text is the whole item.
  const whole = !item.truncated && chars <= text.length;
  const lines = trimmed === '' ? 0 : trimmed.split(/\r?\n/).length;
  if (lines > 1 && whole) return { kind: 'lines', count: lines };
  return chars >= LONG_TEXT_CHARS ? { kind: 'chars', count: chars } : null;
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
