import { describe, expect, it } from 'vitest';
import type { ClipboardHistoryItem } from '../../../api/clipboardHistory';
import { MAX_CLIPBOARD_ITEMS, clipboardEntryType, clipboardRowCap, copyErrorKey, isCompactSize, summarizeFiles, unavailableReason, visibleItems } from './clipboardData';

function text(id: string, copiedAt: string, extra: Partial<ClipboardHistoryItem> = {}): ClipboardHistoryItem {
  return { id, kind: 'text', copiedAt, text: id, available: true, ...extra };
}

describe('visibleItems', () => {
  it('keeps the service order', () => {
    const items = [text('b', '2026-01-01T00:00:00Z'), text('a', '2026-03-01T00:00:00Z')];
    expect(visibleItems(items).map(i => i.id)).toEqual(['b', 'a']);
  });

  it('keeps only the first ten', () => {
    const items = Array.from({ length: 14 }, (_, n) => text(`i${n}`, new Date(2026, 0, 1, 0, n).toISOString()));
    const out = visibleItems(items);
    expect(out).toHaveLength(MAX_CLIPBOARD_ITEMS);
    expect(out[0].id).toBe('i0');
  });
});

describe('clipboardRowCap', () => {
  it('derives the row count from the grid rows', () => {
    expect(clipboardRowCap('2x2')).toBe(3);
    expect(clipboardRowCap('4x2')).toBe(3);
    expect(clipboardRowCap('2x4')).toBe(6);
    expect(clipboardRowCap('4x4')).toBe(6);
    expect(clipboardRowCap('4x6')).toBe(9);
    expect(clipboardRowCap('6x5')).toBe(7);
  });

  it('never exceeds the history maximum', () => {
    expect(clipboardRowCap('8x8')).toBe(MAX_CLIPBOARD_ITEMS);
    expect(clipboardRowCap('4x7')).toBe(MAX_CLIPBOARD_ITEMS);
  });

  it('caps the visible items', () => {
    const items = Array.from({ length: 10 }, (_, n) => text(`i${n}`, new Date(2026, 0, 1, 0, n).toISOString()));
    expect(visibleItems(items, clipboardRowCap('4x2'))).toHaveLength(3);
    expect(visibleItems(items, clipboardRowCap('4x4'))).toHaveLength(6);
  });
});

describe('isCompactSize', () => {
  it('is true only for two-column tiles', () => {
    expect(isCompactSize('2x2')).toBe(true);
    expect(isCompactSize('2x4')).toBe(true);
    expect(isCompactSize('4x2')).toBe(false);
    expect(isCompactSize('4x4')).toBe(false);
    expect(isCompactSize('6x4')).toBe(false);
  });
});

describe('unavailableReason', () => {
  it('is null for an available item', () => {
    expect(unavailableReason(text('a', '2026-01-01T00:00:00Z'))).toBeNull();
  });

  it('names an oversize image', () => {
    const item: ClipboardHistoryItem = {
      id: 'i', kind: 'image', copiedAt: '2026-01-01T00:00:00Z', available: false,
      image: { width: 9000, height: 9000, tooLarge: true },
    };
    expect(unavailableReason(item)).toBe('imageTooLarge');
  });

  it('names missing files', () => {
    const item: ClipboardHistoryItem = {
      id: 'f', kind: 'files', copiedAt: '2026-01-01T00:00:00Z', available: false,
      files: [{ name: 'a.txt', path: '/a.txt', exists: false }],
    };
    expect(unavailableReason(item)).toBe('files');
  });

  it('falls back to generic when the service gives no cause', () => {
    expect(unavailableReason(text('t', '2026-01-01T00:00:00Z', { available: false }))).toBe('generic');
  });
});

describe('summarizeFiles', () => {
  const files = (names: string[]): ClipboardHistoryItem => ({
    id: 'f', kind: 'files', copiedAt: '2026-01-01T00:00:00Z', available: true,
    files: names.map(name => ({ name, path: `/${name}`, exists: true })),
  });

  it('returns the first name and how many follow', () => {
    expect(summarizeFiles(files(['a', 'b', 'c']))).toEqual({ name: 'a', more: 2 });
  });

  it('has no remainder for a single file', () => {
    expect(summarizeFiles(files(['a']))).toEqual({ name: 'a', more: 0 });
  });

  it('survives a missing file list', () => {
    expect(summarizeFiles({ id: 'x', kind: 'files', copiedAt: '2026-01-01T00:00:00Z', available: true })).toEqual({ name: '', more: 0 });
  });
});

describe('copyErrorKey', () => {
  it('maps known service codes and falls back to the generic failure', () => {
    expect(copyErrorKey('tooLarge')).toBe('panel.widget.clipboard.copyError.tooLarge');
    expect(copyErrorKey('missingFiles')).toBe('panel.widget.clipboard.copyError.missingFiles');
    expect(copyErrorKey('notFound')).toBe('panel.widget.clipboard.copyError.notFound');
    expect(copyErrorKey('copyFailed')).toBe('panel.widget.clipboard.copyFailed');
    expect(copyErrorKey(null)).toBe('panel.widget.clipboard.copyFailed');
  });
});

describe('clipboardEntryType', () => {
  const at = '2026-01-01T00:00:00Z';
  const files = (...names: string[]): ClipboardHistoryItem => ({
    id: 'f', kind: 'files', copiedAt: at, available: true,
    files: names.map(name => ({ name, path: `C:\\${name}`, exists: true })),
  });

  it('reads a lone web address as a link and anything else as text', () => {
    expect(clipboardEntryType(text('https://example.com/a?b=1', at))).toEqual({ type: 'link' });
    expect(clipboardEntryType(text('  http://example.com  ', at))).toEqual({ type: 'link' });
    expect(clipboardEntryType(text('see https://example.com', at))).toEqual({ type: 'text' });
    expect(clipboardEntryType(text('example.com', at))).toEqual({ type: 'text' });
  });

  it('counts files, and calls a list of only pictures images', () => {
    expect(clipboardEntryType(files('a.PNG', 'b.jpg', 'c.webp'))).toEqual({ type: 'images', count: 3 });
    expect(clipboardEntryType(files('a.png', 'notes.txt'))).toEqual({ type: 'files', count: 2 });
    expect(clipboardEntryType(files())).toEqual({ type: 'files', count: 0 });
  });

  it('keeps a copied bitmap as one image', () => {
    expect(clipboardEntryType({ id: 'i', kind: 'image', copiedAt: at, available: true, image: { width: 1, height: 1, tooLarge: false } }))
      .toEqual({ type: 'image' });
  });
});
