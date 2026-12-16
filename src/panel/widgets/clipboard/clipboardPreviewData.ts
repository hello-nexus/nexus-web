// Catalog preview fixture - fake payload, untranslated by design. ONE complete
// size-independent snapshot covering every row kind and the unavailable states
// ClipboardWidget renders (previewMode.test.tsx is the fixture-sync gate).
import type { ClipboardHistoryPayload } from '../../../api/clipboardHistory';
import { previewWallpaperUri } from '../common/previewAssets';

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Image rows show this stand-in instead of fetching the service thumbnail. */
export const CLIPBOARD_PREVIEW_THUMBNAIL = previewWallpaperUri(210);

export function clipboardPreview(nowMs: number): ClipboardHistoryPayload {
  const ago = (ms: number) => new Date(nowMs - ms).toISOString();
  return {
    supported: true,
    paused: false,
    items: [
      { id: 'p1', kind: 'text', copiedAt: ago(MIN), text: 'npm run build && npm test', available: true },
      {
        id: 'p2', kind: 'image', copiedAt: ago(8 * MIN), available: true,
        image: { width: 1920, height: 1080, tooLarge: false },
      },
      { id: 'p3', kind: 'text', copiedAt: ago(35 * MIN), text: 'https://example.com/docs/getting-started', available: true },
      {
        id: 'p4', kind: 'files', copiedAt: ago(2 * HOUR), available: true,
        files: [
          { name: 'report-q3.pdf', path: 'C:\\Docs\\report-q3.pdf', exists: true },
          { name: 'notes.txt', path: 'C:\\Docs\\notes.txt', exists: true },
          { name: 'budget.xlsx', path: 'C:\\Docs\\budget.xlsx', exists: true },
        ],
      },
      {
        id: 'p5', kind: 'files', copiedAt: ago(5 * HOUR), available: false,
        files: [{ name: 'old-backup.zip', path: 'D:\\Temp\\old-backup.zip', exists: false }],
      },
      {
        id: 'p6', kind: 'image', copiedAt: ago(9 * HOUR), available: false,
        image: { width: 12000, height: 8000, tooLarge: true },
      },
    ],
  };
}
