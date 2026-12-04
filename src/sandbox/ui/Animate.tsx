// `ui-animate`: plays an enter or exit animation on its children. Exit is possible because the
// wrapper stays mounted for the length of the animation after `show` turns false, then draws nothing.

import { useEffect, useState, type CSSProperties } from 'react';
import type { HostProps } from './components';
import { ANIMATE_DELAY_MAX_MS, animateMs, clampNum, oneOf } from './hostHelpers';
import { prefersReducedMotion } from './motion';
import styles from './Animate.module.scss';

const KINDS = ['fade', 'slide-up', 'slide-down', 'scale'] as const;
const ENTER = { fade: styles.enterFade, 'slide-up': styles.enterSlideUp, 'slide-down': styles.enterSlideDown, scale: styles.enterScale };
const EXIT = { fade: styles.exitFade, 'slide-up': styles.exitSlideUp, 'slide-down': styles.exitSlideDown, scale: styles.exitScale };
// Past the animation length, so a missed animationend cannot leave the children hidden but mounted.
const EXIT_GRACE_MS = 120;

export function AnimateHost(p: HostProps) {
  const kind = oneOf(p.kind, KINDS) ?? 'fade';
  const ms = animateMs(p.duration);
  const delay = clampNum(p.delay, 0, ANIMATE_DELAY_MAX_MS, 0) ?? 0;
  const show = p.show !== false;
  const reduced = prefersReducedMotion();
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>(show ? 'in' : 'gone');
  if (show && phase !== 'in') setPhase('in');
  if (!show && phase === 'in') setPhase(reduced ? 'gone' : 'out');

  useEffect(() => {
    if (phase !== 'out') return;
    const id = window.setTimeout(() => setPhase('gone'), ms + EXIT_GRACE_MS);
    return () => window.clearTimeout(id);
  }, [phase, ms]);

  if (phase === 'gone') return null;
  const cls = [styles.root, p.grow ? styles.grow : '', reduced ? '' : (phase === 'in' ? ENTER[kind] : EXIT[kind])].filter(Boolean).join(' ');
  return (
    <div
      // A new trigger remounts the box, which replays the enter animation.
      key={p.trigger == null ? '' : String(p.trigger)}
      className={cls}
      style={{ '--anim-ms': `${ms}ms`, '--anim-delay': `${delay}ms` } as CSSProperties}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget && phase === 'out') setPhase('gone'); }}
    >
      {p.children}
    </div>
  );
}
