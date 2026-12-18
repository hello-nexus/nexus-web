import { useEffect, useState } from 'react';
import { fetchClipboardThumbnail } from '../../../api/clipboardHistory';

/** Object URL for an image item's thumbnail, or null until loaded or when the fetch fails. */
export function useClipboardThumbnail(id: string, enabled: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let made: string | null = null;
    void fetchClipboardThumbnail(id).then(blob => {
      if (cancelled || !blob || blob.size === 0) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    });
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [id, enabled]);

  return url;
}
