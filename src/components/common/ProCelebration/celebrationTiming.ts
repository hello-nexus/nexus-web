/** Time from mount until the hero starts to leave. */
export const HOLD_MS = 2700;
/** The hero dissolving and the app coming back. */
export const EXIT_MS = 1000;
/** Shorter, plain fade for reduced motion. */
export const REDUCED_HOLD_MS = 1200;
export const REDUCED_EXIT_MS = 300;
/** When the sparkle burst fires, as the badge lands. */
export const BURST_AT_MS = 850;

export const PARTICLE_COLORS = ['#fff2bc', '#f8df88', '#e2b84e', '#ffffff'] as const;

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  color: string;
}

/** A radial burst from the origin: speeds and sizes vary so it reads as a spray, not a ring. */
export function makeBurst(count: number, rand: () => number = Math.random): Particle[] {
  return Array.from({ length: count }, () => {
    const angle = rand() * Math.PI * 2;
    const speed = 160 + rand() * 640;
    return {
      x: 0,
      y: 0,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      age: 0,
      life: 0.9 + rand() * 1.1,
      size: 1.5 + rand() * 3.5,
      color: PARTICLE_COLORS[Math.floor(rand() * PARTICLE_COLORS.length)],
    };
  });
}

const DRAG = 2.2;
const GRAVITY = 90;

/** Advances every particle by `dt` seconds and drops the ones past their life. */
export function stepParticles(particles: readonly Particle[], dt: number): Particle[] {
  const damp = Math.exp(-DRAG * dt);
  return particles.flatMap(p => {
    const age = p.age + dt;
    if (age >= p.life) return [];
    const vx = p.vx * damp;
    const vy = p.vy * damp + GRAVITY * dt;
    return [{ ...p, age, vx, vy, x: p.x + vx * dt, y: p.y + vy * dt }];
  });
}

/** 1 at birth, easing to 0 at the end of life. */
export const particleAlpha = (p: Particle): number => {
  const left = 1 - p.age / p.life;
  return left * left;
};
