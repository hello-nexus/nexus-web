import { useCallback, useEffect, useState } from 'react';
import { fetchAssistantStatus, type AiAssistantProgressFrame, type AiAssistantStatus } from '../api/aiIntegration';
import { localSetupState, type LocalSetupState } from '../components/views/SettingsView/assistantProgress';
import { useTopic } from './useMultiplexSocket';

export const STATUS_POLL_MS = 3000;
export const SETUP_POLL_MS = 1000;

/**
 * Local assistant state read from the service (`/ai/assistant/status` plus the live `aiAssistant` frames),
 * so it survives a remount. Null until the first status arrives or while `enabled` is false. Polls while
 * the page is visible (faster during a download or install) and never while it is hidden; becoming visible
 * again refetches at once. `apply` takes the status a mutation returned.
 */
export function useLocalAssistantSetup(enabled: boolean) {
  const [assistant, setAssistant] = useState<AiAssistantStatus | null>(null);
  const frame = useTopic<AiAssistantProgressFrame>('aiAssistant', enabled);

  const refresh = useCallback(async () => {
    const next = await fetchAssistantStatus().catch(() => null);
    if (next) setAssistant(next);
  }, []);

  useEffect(() => {
    if (!enabled) { setAssistant(null); return; }
    void refresh();
  }, [enabled, refresh]);

  const setup: LocalSetupState | null = enabled && assistant ? localSetupState(assistant, frame) : null;
  const inFlight = setup?.inFlight === true;
  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void refresh();
    }, inFlight ? SETUP_POLL_MS : STATUS_POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, inFlight, refresh]);

  return { assistant: enabled ? assistant : null, setup, refresh, apply: setAssistant };
}
