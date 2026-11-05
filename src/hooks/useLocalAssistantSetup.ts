import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { fetchAssistantStatus, type AiAssistantProgressFrame, type AiAssistantStatus } from '../api/aiIntegration';
import { localSetupState, type LocalSetupState } from '../components/views/SettingsView/assistantProgress';
import { useTopic } from './useMultiplexSocket';

export const STATUS_POLL_MS = 3000;
export const SETUP_POLL_MS = 1000;

/**
 * Local assistant state read from the service (`/ai/assistant/status` plus the live `aiAssistant` frames),
 * so it survives a remount. Null until the first status arrives or while `enabled` is false. Polls while
 * the page is visible (faster during a download or install) and never while it is hidden; becoming visible
 * again refetches at once. `apply` takes the status a mutation returned. A poll never overlaps another, and a
 * response older than a later `apply` is dropped. While `pausedRef.current` is true the surface that owns
 * the controls polls instead, so this hook does not.
 */
export function useLocalAssistantSetup(enabled: boolean, pausedRef?: RefObject<boolean>) {
  const [assistant, setAssistant] = useState<AiAssistantStatus | null>(null);
  const frame = useTopic<AiAssistantProgressFrame>('aiAssistant', enabled);
  const seqRef = useRef(0);
  const pollingRef = useRef(false);

  const refresh = useCallback(async () => {
    const seq = ++seqRef.current;
    const next = await fetchAssistantStatus().catch(() => null);
    if (next && seqRef.current === seq) setAssistant(next);
  }, []);

  const apply = useCallback((next: AiAssistantStatus) => {
    seqRef.current += 1;
    setAssistant(next);
  }, []);

  useEffect(() => {
    if (!enabled) { setAssistant(null); return; }
    void refresh();
  }, [enabled, refresh]);

  const setup: LocalSetupState | null = enabled && assistant ? localSetupState(assistant, frame) : null;
  const inFlight = setup?.inFlight === true;
  useEffect(() => {
    if (!enabled) return;
    const poll = async () => {
      if (pollingRef.current || pausedRef?.current || document.visibilityState === 'hidden') return;
      pollingRef.current = true;
      try { await refresh(); } finally { pollingRef.current = false; }
    };
    const id = window.setInterval(() => { void poll(); }, inFlight ? SETUP_POLL_MS : STATUS_POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, inFlight, refresh, pausedRef]);

  return { assistant: enabled ? assistant : null, setup, refresh, apply };
}
