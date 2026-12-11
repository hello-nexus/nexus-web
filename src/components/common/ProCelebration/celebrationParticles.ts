export const GOLD = ['#fff2bc', '#f8df88', '#e2b84e', '#c99a2e', '#ffffff'] as const;

export interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string }
export interface Confetti {
  x: number; y: number; vx: number; vy: number; age: number; life: number;
  w: number; h: number; angle: number; spin: number; flip: number; flipRate: number; color: string;
}
export interface Ember { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number }
/** A light streak travelling toward the center along `angle`; `delay` staggers the starts. */
export interface Streak { angle: number; from: number; delay: number; dur: number; width: number }

type Rand = () => number;
const pick = <T,>(items: readonly T[], rand: Rand): T => items[Math.floor(rand() * items.length)];

export function makeSparks(count: number, rand: Rand = Math.random): Spark[] {
  return Array.from({ length: count }, () => {
    const angle = rand() * Math.PI * 2;
    const speed = 220 + rand() * 1100;
    return {
      x: 0, y: 0, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      age: 0, life: 0.7 + rand() * 1, size: 3 + rand() * 3.5, color: pick(GOLD, rand),
    };
  });
}

export function makeConfetti(count: number, rand: Rand = Math.random): Confetti[] {
  return Array.from({ length: count }, () => {
    const angle = -Math.PI / 2 + (rand() - 0.5) * Math.PI * 1.3;
    const speed = 380 + rand() * 760;
    return {
      x: 0, y: 0, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, age: 0, life: 2.2 + rand() * 1.4,
      w: 13 + rand() * 14, h: 8 + rand() * 9, angle: rand() * Math.PI * 2, spin: (rand() - 0.5) * 12,
      flip: rand() * Math.PI * 2, flipRate: 5 + rand() * 9, color: pick(GOLD, rand),
    };
  });
}

export function makeEmber(width: number, height: number, rand: Rand = Math.random): Ember {
  return {
    x: (rand() - 0.5) * width * 0.8, y: height / 2 + 10, vx: (rand() - 0.5) * 30, vy: -(40 + rand() * 90),
    age: 0, life: 2 + rand() * 2, size: 1 + rand() * 2.2,
  };
}

export function makeStreaks(count: number, reach: number, rand: Rand = Math.random): Streak[] {
  return Array.from({ length: count }, () => ({
    angle: rand() * Math.PI * 2, from: reach * (0.7 + rand() * 0.5), delay: rand() * 0.45, dur: 0.45 + rand() * 0.35, width: 3.5 + rand() * 3.5,
  }));
}

const DRAG = 2.6;
const GRAVITY = 520;

export function stepSparks(sparks: readonly Spark[], dt: number): Spark[] {
  const damp = Math.exp(-DRAG * dt);
  return sparks.flatMap(p => {
    const age = p.age + dt;
    if (age >= p.life) return [];
    const vx = p.vx * damp;
    const vy = p.vy * damp + GRAVITY * dt;
    return [{ ...p, age, vx, vy, x: p.x + vx * dt, y: p.y + vy * dt }];
  });
}

export function stepConfetti(pieces: readonly Confetti[], dt: number): Confetti[] {
  const damp = Math.exp(-1.4 * dt);
  return pieces.flatMap(p => {
    const age = p.age + dt;
    if (age >= p.life) return [];
    const vx = p.vx * damp;
    const vy = p.vy * damp + GRAVITY * 0.6 * dt;
    return [{ ...p, age, vx, vy, x: p.x + vx * dt, y: p.y + vy * dt, angle: p.angle + p.spin * dt, flip: p.flip + p.flipRate * dt }];
  });
}

export function stepEmbers(embers: readonly Ember[], dt: number): Ember[] {
  return embers.flatMap(p => {
    const age = p.age + dt;
    if (age >= p.life) return [];
    return [{ ...p, age, x: p.x + p.vx * dt + Math.sin(age * 3 + p.size) * 8 * dt, y: p.y + p.vy * dt }];
  });
}

/** 1 at birth, easing to 0 at the end of life. */
export const fade = (age: number, life: number): number => {
  const left = Math.max(0, 1 - age / life);
  return left * left;
};

/** Streak position 0 (far) to 1 (center) at time t seconds, or null when it is not travelling. */
export function streakProgress(s: Streak, t: number): number | null {
  const k = (t - s.delay) / s.dur;
  if (k <= 0 || k >= 1) return null;
  return k * k * k;
}
