import { WINGMAN_BUILD } from '../lib/wingmanBuild';
import { useWingmanAsk } from '../hooks/useWingmanAsk';
import { useWingmanStatus } from '../hooks/useWingmanStatus';
import { useLocalAssistantSetup } from '../hooks/useLocalAssistantSetup';

// The search palette's Wingman state. The public flavor gets inert stand-ins, so it never imports the ask, status or
// local-setup clients behind them.

type Ask = ReturnType<typeof useWingmanAsk>;
type Status = ReturnType<typeof useWingmanStatus>;
type LocalSetup = ReturnType<typeof useLocalAssistantSetup>;

const IDLE_ASK: Ask = {
  state: 'idle', question: null, exchange: null, startedAt: null, askId: null,
  adopt: () => {}, ask: () => Promise.resolve(null), reset: () => {},
};
const NO_STATUS: Status = {
  status: null, pending: null, refresh: () => Promise.resolve(null), setConfig: () => Promise.resolve(),
};
const NO_LOCAL_SETUP: LocalSetup = { assistant: null, setup: null, refresh: () => Promise.resolve(), apply: () => {} };

export const useSearchWingmanAsk: () => Ask = WINGMAN_BUILD ? useWingmanAsk : () => IDLE_ASK;
export const useSearchWingmanStatus: (enabled: boolean, onPendingCleared?: () => void) => Status = WINGMAN_BUILD ? useWingmanStatus : () => NO_STATUS;
export const useSearchLocalSetup: (enabled: boolean) => LocalSetup = WINGMAN_BUILD ? useLocalAssistantSetup : () => NO_LOCAL_SETUP;
