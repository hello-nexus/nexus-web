import { useCallback, useEffect, useRef, useState } from 'react';
import { wingmanAskFinished, wingmanAskStarted } from '../lib/wingmanActivity';
import { askWingman, type WingmanAskResult, type WingmanExchange } from '../api/wingman';

export type WingmanAskState = 'idle' | 'loading' | 'success' | 'busy' | 'error';

export interface WingmanAsk {
  state: WingmanAskState;
  question: string | null;
  exchange: WingmanExchange | null;
  /** Single-flight: a call while one is running resolves to null without sending. */
  ask: (text: string) => Promise<WingmanAskResult | null>;
  /** Back to idle; ignored while a request is in flight. */
  reset: () => void;
}

export function useWingmanAsk(): WingmanAsk {
  const [state, setState] = useState<WingmanAskState>('idle');
  const [question, setQuestion] = useState<string | null>(null);
  const [exchange, setExchange] = useState<WingmanExchange | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const ask = useCallback(async (text: string) => {
    if (inFlight.current) return null;
    inFlight.current = true;
    setState('loading');
    setQuestion(text);
    setExchange(null);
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

  return { state, question, exchange, ask, reset };
}
