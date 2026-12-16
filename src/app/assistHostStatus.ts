import { useSyncExternalStore } from 'react';
import { isAssistMode } from '../api/assistTransport';
import { fetchSupportAssistStatus, type AssistStatus } from '../sandbox/supportAssistClient';

// One poll shared by the approval prompt and the session pill.
const IDLE_POLL_MS = 3000;
const LIVE_POLL_MS = 1000;

let current: AssistStatus | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function isLive(status: AssistStatus | null): boolean {
  return !!status && status.state !== 'off' && status.state !== 'ended';
}

async function poll(): Promise<void> {
  timer = null;
  const next = await fetchSupportAssistStatus().catch(() => null);
  if (JSON.stringify(next) !== JSON.stringify(current)) {
    current = next;
    listeners.forEach(fn => fn());
  }
  if (listeners.size > 0) timer = setTimeout(() => void poll(), isLive(current) ? LIVE_POLL_MS : IDLE_POLL_MS);
}

/** Re-reads the status now, e.g. right after the customer decides. */
export function refreshAssistHostStatus(): void {
  if (timer) clearTimeout(timer);
  void poll();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  if (listeners.size === 1 && !timer) void poll();
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0 && timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

const noopSubscribe = () => () => {};

/** The customer-side Remote Assist status; always null inside the rep's assist dashboard. */
export function useAssistHostStatus(): AssistStatus | null {
  const assist = isAssistMode();
  return useSyncExternalStore(assist ? noopSubscribe : subscribe, () => (assist ? null : current));
}
