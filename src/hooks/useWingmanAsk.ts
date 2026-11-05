import { useCallback, useEffect, useRef, useState } from 'react';
import { wingmanAskFinished, wingmanAskStarted } from '../lib/wingmanActivity';
import { MAX_ASK_CHARS } from '../components/views/WingmanPage/wingmanUtils';
import { askWingman, type WingmanAskResult, type WingmanExchange } from '../api/wingman';

export type WingmanAskState = 'idle' | 'loading' | 'success' | 'busy' | 'unavailable' | 'tooLong' | 'error';

export interface WingmanAsk {
  state: WingmanAskState;
  question: string | null;
  exchange: WingmanExchange | null;
  /** Epoch ms the running ask began, null when none. */
  startedAt: number | null;
  /** Show an exchange that finished elsewhere as this surface's answer. */
  adopt: (exchange: WingmanExchange) => void;
  /** Single-flight: a call while one is running resolves to null without sending. */
  ask: (text: string) => Promise<WingmanAskResult | null>;
  /** Back to idle; ignored while a request is in flight. */
  reset: () => void;
}

export function useWingmanAsk(): WingmanAsk {
  const [state, setState] = useState<WingmanAskState>('idle');
  const [question, setQuestion] = useState<string | null>(null);
  const [exchange, setExchange] = useState<WingmanExchange | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const ask = useCallback(async (text: string) => {
    if (inFlight.current) return null;
    if (text.trim().length > MAX_ASK_CHARS) {
      setState('tooLong');
      return { kind: 'tooLong' } as const;
    }
    inFlight.current = true;
    setState('loading');
    setQuestion(text);
    setExchange(null);
    setStartedAt(Date.now());
    let result: WingmanAskResult;
    wingmanAskStarted();
    try {
      result = await askWingman(text);
    } catch {
      result = { kind: 'error' };
    }
    inFlight.current = false;
    wingmanAskFinished();
    if (mounted.current) {
      setStartedAt(null);
      if (result.kind === 'ok') {
        setExchange(result.exchange);
        setState('success');
      } else {
        setState(result.kind);
      }
    }
    return result;
  }, []);

  const reset = useCallback(() => {
    if (inFlight.current) return;
    setState('idle');
    setQuestion(null);
    setExchange(null);
  }, []);

  const adopt = useCallback((next: WingmanExchange) => {
    if (inFlight.current) return;
    setQuestion(next.question);
    setExchange(next);
    setState('success');
  }, []);

  return { state, question, exchange, startedAt, adopt, ask, reset };
}
