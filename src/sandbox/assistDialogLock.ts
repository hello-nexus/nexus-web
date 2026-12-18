// Global lock tracking whether a host-owned Remote Assist top-layer <dialog>
// is currently open. While active, sandboxed app elements that can enter the
// top layer or portal onto document.body (ui-youtube fullscreen, ui-confirm,
// ui-mediaimport, ui-select, ui-tooltip) are refused so the app cannot stack
// content over or interfere with the assist confirmation dialog.

import { useSyncExternalStore } from 'react';

let openCount = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function acquireAssistDialogLock(): () => void {
  openCount += 1;
  notify();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openCount = Math.max(0, openCount - 1);
    notify();
  };
}

export function isAssistDialogOpen(): boolean {
  return openCount > 0;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAssistDialogOpen(): boolean {
  return useSyncExternalStore(subscribe, isAssistDialogOpen, isAssistDialogOpen);
}
