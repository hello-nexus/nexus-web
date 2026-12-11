import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../../lib/i18n';
import { NexusProBadge } from '../../icons/NexusProBadge';
import { playCelebrationSound, type CelebrationSound } from './celebrationSound';
import {
  fade, makeConfetti, makeEmber, makeSparks, makeStreaks, stepConfetti, stepEmbers, stepSparks, streakProgress,
  type Confetti, type Ember, type Spark, type Streak,
} from './celebrationParticles';
import {
  EMBERS_FROM_MS, EXIT_MS, FORM_AT_MS, HOLD_MS, IMPACT_AT_MS, REDUCED_EXIT_MS, REDUCED_HOLD_MS,
} from './celebrationTiming';
import styles from './ProCelebration.module.scss';

const BADGE_HEIGHT = 140;
const SPARK_COUNT = 260;
const CONFETTI_COUNT = 46;
const STREAK_COUNT = 34;
const EMBER_RATE_PER_S = 22;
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
  const sound = useRef<CelebrationSound | null>(null);

  const leave = useCallback(() => setPhase(current => (current === 'play' ? 'exit' : current)), []);
  const skip = useCallback(() => { sound.current?.skip(); leave(); }, [leave]);

  useEffect(() => {
    sound.current = playCelebrationSound({ reduced });
    return () => { sound.current?.dispose(); sound.current = null; };
  }, [reduced]);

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
      skip();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [skip]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || reduced) return undefined;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const width = window.innerWidth;
    const height = window.innerHeight;
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    const reach = Math.hypot(width, height) / 2;
    const streaks: Streak[] = makeStreaks(STREAK_COUNT, reach);
    let sparks: Spark[] = [];
    let confetti: Confetti[] = [];
    let embers: Ember[] = [];
    let frame = 0;
    const start = performance.now();
    let last = start;
    let fired = false;
    let emberDebt = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const elapsed = now - start;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (!fired && elapsed >= IMPACT_AT_MS) {
        fired = true;
        sparks = makeSparks(SPARK_COUNT);
        confetti = makeConfetti(CONFETTI_COUNT);
      }
      if (elapsed >= EMBERS_FROM_MS && elapsed < HOLD_MS) {
        emberDebt += EMBER_RATE_PER_S * dt;
        while (emberDebt >= 1) { emberDebt -= 1; embers.push(makeEmber(width, height)); }
      }
      sparks = stepSparks(sparks, dt);
      confetti = stepConfetti(confetti, dt);
      embers = stepEmbers(embers, dt);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, el.width, el.height);
      ctx.setTransform(dpr, 0, 0, dpr, (width / 2) * dpr, (height / 2) * dpr);
      ctx.lineCap = 'round';

      // Light streaks converging on the center, fusing into the badge.
      ctx.globalCompositeOperation = 'lighter';
      const formT = (elapsed - FORM_AT_MS) / 1000;
      if (formT > 0 && elapsed < IMPACT_AT_MS + 80) {
        for (const s of streaks) {
          const k = streakProgress(s, formT);
          if (k === null) continue;
          const head = s.from * (1 - k);
          const tail = head + 60 + s.from * 0.18 * (1 - k);
          const cos = Math.cos(s.angle);
          const sin = Math.sin(s.angle);
          const grad = ctx.createLinearGradient(cos * tail, sin * tail, cos * head, sin * head);
          grad.addColorStop(0, 'rgba(226,184,78,0)');
          grad.addColorStop(1, 'rgba(255,242,188,0.95)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = s.width;
          ctx.beginPath();
          ctx.moveTo(cos * tail, sin * tail);
          ctx.lineTo(cos * head, sin * head);
          ctx.stroke();
        }
      }
      // Sparks with short fading trails.
      for (const p of sparks) {
        ctx.globalAlpha = fade(p.age, p.life);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      for (const p of embers) {
        ctx.globalAlpha = Math.sin((p.age / p.life) * Math.PI) * 0.8;
        ctx.fillStyle = '#f8df88';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      // Metallic confetti: the squash on one axis reads as tumbling in depth, and the shade follows it.
      ctx.globalCompositeOperation = 'source-over';
      for (const p of confetti) {
        const face = Math.cos(p.flip);
        ctx.globalAlpha = Math.min(1, fade(p.age, p.life) * 2.2);
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.scale(1, Math.max(0.08, Math.abs(face)));
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.fillStyle = face > 0 ? 'rgba(255,255,255,0.35)' : 'rgba(80,50,0,0.35)';
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); skip(); }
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
      onClick={skip}
      onKeyDown={onKeyDown}
    >
      <div className={`${styles.stage} ${styles.stageRail}`} style={{ width: railWidth }} />
      <div className={`${styles.stage} ${styles.stagePage}`} style={{ left: railWidth }} />
      <div className={styles.fx}>
        <div className={styles.rays} aria-hidden="true" />
        <div className={styles.ring} aria-hidden="true" />
        <div className={`${styles.ring} ${styles.ringLate}`} aria-hidden="true" />
        <div className={styles.hero}>
          <div className={styles.badgeSlot}>
            <div className={styles.badge}>
              <NexusProBadge height={BADGE_HEIGHT} />
              <span className={styles.sheen} aria-hidden="true" />
            </div>
          </div>
          <h2 className={styles.title}>{planName}</h2>
          <p className={styles.welcome}>{t('account.billing.celebration.welcome')}</p>
        </div>
        <canvas ref={canvas} className={styles.particles} aria-hidden="true" />
        <div className={styles.flash} aria-hidden="true" />
      </div>
    </div>,
    document.body,
  );
}
