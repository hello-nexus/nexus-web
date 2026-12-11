import { ProCelebration } from '../components/common/ProCelebration/ProCelebration';
import { useProActivation } from '../lib/useProActivation';

/** Mounted once at the app root: plays the Pro celebration over everything when a checkout in this window turns the account Pro. */
export function ProActivationHost({ onReveal }: { onReveal?: () => void }) {
  const { playing, planName, done } = useProActivation();
  return playing ? <ProCelebration planName={planName} onReveal={onReveal} onDone={done} /> : null;
}
