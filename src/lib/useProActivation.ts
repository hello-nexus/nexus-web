import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppBilling } from './appBilling';
import { stepProActivation } from './proActivation';

/** True for one celebration after an in-app checkout turns the account Pro; `done` ends it. */
export function useProActivation(): { playing: boolean; planName: string; done: () => void } {
  const { access } = useAppBilling();
  const armed = useRef(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const next = stepProActivation(armed.current, access);
    armed.current = next.armed;
    if (next.fire) setPlaying(true);
  }, [access]);
  const done = useCallback(() => setPlaying(false), []);
  const planName = access.status === 'on' ? access.me.plan?.name ?? 'Nexus Pro' : 'Nexus Pro';
  return { playing, planName, done };
}
