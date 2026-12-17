import { useSyncExternalStore } from 'react';
import { ASSIST_STATUS_CHANGED_EVENT, fetchSupportAssistStatus, type AssistStatus } from '../sandbox/supportAssistClient';

// One poll shared by the approval prompt and the session pill.
// Nobody can connect before the customer creates a code, so an off or ended status
// stops the poll; starting an offer, deciding or ending re-reads it through the change event.
const FAILED_RETRY_MS = 3000;
const LIVE_POLL_MS = 1000;

let current: AssistStatus | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let generation = 0;

function isLive(status: AssistStatus | null): boolean {
  return !!status && status.state !== 'off' && status.state !== 'ended';
}

async function poll(): Promise<void> {
  timer = null;
  const mine = ++generation;
  const next = await fetchSupportAssistStatus().catch(() => null);
  if (mine !== generation) return;
  if (JSON.stringify(next) !== JSON.stringify(current)) {
    current = next;
    listeners.forEach(fn => fn());
  }
  if (listeners.size === 0) return;
  if (next === null) timer = setTimeout(() => void poll(), FAILED_RETRY_MS);
  else if (isLive(next)) timer = setTimeout(() => void poll(), LIVE_POLL_MS);
}

/** Re-reads the status now, e.g. right after the customer decides. */
export function refreshAssistHostStatus(): void {
  if (timer) clearTimeout(timer);
  void poll();
}

function onStatusChanged(): void {
  if (listeners.size > 0) refreshAssistHostStatus();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  if (listeners.size === 1) {
    window.addEventListener(ASSIST_STATUS_CHANGED_EVENT, onStatusChanged);
    if (!timer) void poll();
  }
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) {
      window.removeEventListener(ASSIST_STATUS_CHANGED_EVENT, onStatusChanged);
      generation += 1;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }
  };
}

/** The customer-side Remote Assist status. */
export function useAssistHostStatus(): AssistStatus | null {
  return useSyncExternalStore(subscribe, () => current);
}
