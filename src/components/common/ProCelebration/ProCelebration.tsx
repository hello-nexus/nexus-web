import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../Button/Button';
import { useTranslation } from '../../../lib/i18n';
import { NexusProBadge } from '../../icons/NexusProBadge';
import {
  BURST_AT_MS, EXIT_MS, HOLD_MS, REDUCED_EXIT_MS, REDUCED_HOLD_MS, makeBurst, particleAlpha, stepParticles, type Particle,
} from './celebrationTiming';
import styles from './ProCelebration.module.scss';

const BADGE_HEIGHT = 140;
const PARTICLE_COUNT = 220;
const MAX_DPR = 1.5;
const RECEDE_ATTRIBUTE = 'data-pro-celebration';
const EXIT_ATTRIBUTE = 'data-pro-celebration-exit';

interface ProCelebrationProps {
  planName: string;
  /** Called as the hero starts to leave, while the app is still covered: the place to navigate. */
  onReveal?: () => void;
  /** Called once the overlay is gone. */
  onDone: () => void;
}

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Full-window Pro moment over the running app: it stays mounted, inert and dimmed beneath. */
export function ProCelebration({ planName, onReveal, onDone }: ProCelebrationProps) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<'play' | 'exit'>('play');
  const [reduced] = useState(prefersReducedMotion);
  const [railWidth] = useState(() => document.querySelector('[data-app-sidebar]')?.getBoundingClientRect().width ?? 0);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const callbacks = useRef({ onReveal, onDone });
  useLayoutEffect(() => { callbacks.current = { onReveal, onDone }; });

  const leave = useCallback(() => setPhase(current => (current === 'play' ? 'exit' : current)), []);

  // The app behind recedes while the overlay plays, settles back as it leaves, and takes no input meanwhile.
  useLayoutEffect(() => {
    const html = document.documentElement;
    const app = document.getElementById('root');
    if (app) app.inert = true;
    const attribute = reduced ? null : phase === 'play' ? RECEDE_ATTRIBUTE : EXIT_ATTRIBUTE;
    if (attribute) html.setAttribute(attribute, '');
    return () => {
      if (attribute) html.removeAttribute(attribute);
    };
  }, [reduced, phase]);
  useLayoutEffect(() => () => {
    const app = document.getElementById('root');
    if (app) app.inert = false;
  }, []);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.focus();
    return () => previous?.focus?.();
  }, []);

  useEffect(() => {
    if (phase === 'play') {
      const timer = window.setTimeout(leave, reduced ? REDUCED_HOLD_MS : HOLD_MS);
      return () => window.clearTimeout(timer);
    }
    callbacks.current.onReveal?.();
    const timer = window.setTimeout(() => callbacks.current.onDone(), reduced ? REDUCED_EXIT_MS : EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [phase, reduced, leave]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      leave();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [leave]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || reduced) return undefined;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    el.width = Math.round(window.innerWidth * dpr);
    el.height = Math.round(window.innerHeight * dpr);
    let particles: Particle[] = [];
    let frame = 0;
    let last = 0;
    const startAt = performance.now() + BURST_AT_MS;
    let fired = false;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now < startAt) return;
      if (!fired) { fired = true; particles = makeBurst(PARTICLE_COUNT); last = now; }
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      particles = stepParticles(particles, dt);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, el.width, el.height);
      ctx.setTransform(dpr, 0, 0, dpr, (window.innerWidth / 2) * dpr, (window.innerHeight / 2) * dpr);
      ctx.globalCompositeOperation = 'lighter';
      for (const p of particles) {
        ctx.globalAlpha = particleAlpha(p);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); leave(); }
  };

  return createPortal(
    <div
      ref={root}
      className={[styles.root, reduced ? styles.reduced : ''].filter(Boolean).join(' ')}
      data-phase={phase}
      role="dialog"
      aria-modal="true"
      aria-label={planName}
      tabIndex={-1}
      onClick={leave}
      onKeyDown={onKeyDown}
    >
      <div className={`${styles.stage} ${styles.stageRail}`} style={{ width: railWidth }} />
      <div className={`${styles.stage} ${styles.stagePage}`} style={{ left: railWidth }} />
      <div className={styles.rays} aria-hidden="true" />
      <div className={styles.ring} aria-hidden="true" />
      <div className={styles.hero}>
        <div className={styles.badge}>
          <NexusProBadge height={BADGE_HEIGHT} />
          <span className={styles.sheen} aria-hidden="true" />
        </div>
        <h2 className={styles.title}>{planName}</h2>
        <p className={styles.welcome}>{t('account.billing.celebration.welcome')}</p>
      </div>
      <div className={styles.skip}>
        <Button size="sm" tone="ghost" onClick={leave}>{t('account.billing.celebration.skip')}</Button>
      </div>
      <canvas ref={canvas} className={styles.particles} aria-hidden="true" />
    </div>,
    document.body,
  );
}
