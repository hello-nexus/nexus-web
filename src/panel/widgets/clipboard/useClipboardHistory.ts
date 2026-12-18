import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CLIPBOARD_HISTORY_TOPIC,
  fetchClipboardHistory,
  parseClipboardFrame,
  type ClipboardHistoryPayload,
} from '../../../api/clipboardHistory';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';

export interface ClipboardHistoryState {
  payload: ClipboardHistoryPayload | null;
  /** The first fetch settled with no payload and no frame has arrived. */
  loadFailed: boolean;
  /** Takes an action answer, which carries the updated payload. */
  apply: (next: ClipboardHistoryPayload | null) => void;
}

/** Initial GET plus the push topic; a frame or action answer outranks a slower initial GET. */
export function useClipboardHistory(enabled: boolean): ClipboardHistoryState {
  const [payload, setPayload] = useState<ClipboardHistoryPayload | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const freshRef = useRef(false);

  const apply = useCallback((next: ClipboardHistoryPayload | null) => {
    if (!next) return;
    freshRef.current = true;
    setPayload(next);
    setLoadFailed(false);
  }, []);

  useTopicCallback(CLIPBOARD_HISTORY_TOPIC, enabled, data => apply(parseClipboardFrame(data)));

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchClipboardHistory().then(res => {
      if (cancelled || freshRef.current) return;
      const next = res ? parseClipboardFrame(res) : null;
      if (next) apply(next);
      else setLoadFailed(true);
    });
    return () => { cancelled = true; };
  }, [enabled, apply]);

  return { payload, loadFailed, apply };
}
