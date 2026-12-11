import { EXIT_MS, HOLD_MS, IMPACT_AT_MS, SHEEN_AT_MS } from './celebrationTiming';

// Created on the Subscribe click (the gesture that lets it run) and used when the celebration starts.
let shared: AudioContext | null = null;
let idleTimer: number | undefined;
let closeTimer: number | undefined;

// A checkout that never completes gives the context back.
const IDLE_RELEASE_MS = 15 * 60 * 1000;
// A remount right after a dispose (StrictMode) reuses the context before this fires.
const CLOSE_DELAY_MS = 50;

const MASTER_GAIN = 0.5;
const SKIP_FADE_S = 0.15;
const CHORD_HZ = [1046.5, 1318.5, 1568, 2093];
// Inharmonic partials (ratio, decay s, peak) of a struck metal plate.
const CLANG_HZ = 480;
const CLANG_PARTIALS: readonly (readonly [number, number, number])[] = [[1, 1, 0.22], [2.76, 0.7, 0.2], [5.4, 0.45, 0.14], [8.93, 0.25, 0.1]];
// Pentatonic pings, an octave above the chord.
const PING_HZ = [2093, 2349, 2637, 3136, 3520, 4186];

/** Creates or resumes the shared context; call from a user gesture. Never throws. */
export function primeCelebrationAudio(): void {
  try {
    if (typeof AudioContext === 'undefined') return;
    shared ??= new AudioContext();
    if (shared.state === 'suspended') void shared.resume().catch(() => {});
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(releaseCelebrationAudio, IDLE_RELEASE_MS);
  } catch {
    shared = null;
  }
}

/** Closes the shared context, if one was primed. */
export function releaseCelebrationAudio(): void {
  window.clearTimeout(idleTimer);
  window.clearTimeout(closeTimer);
  const ctx = shared;
  shared = null;
  try { void ctx?.close().catch(() => {}); } catch { /* already closed */ }
}

export interface CelebrationSound {
  /** Fades the sound out fast. */
  skip: () => void;
  /** Stops every scheduled source and closes the context. */
  dispose: () => void;
}

const SILENT: CelebrationSound = { skip: () => {}, dispose: () => {} };

/** Plays the celebration cue against the shared context, or does nothing when audio is unavailable. Never throws. */
export function playCelebrationSound({ reduced }: { reduced: boolean }): CelebrationSound {
  window.clearTimeout(closeTimer);
  window.clearTimeout(idleTimer);
  const ctx = shared;
  if (!ctx || ctx.state !== 'running') return SILENT;
  try {
    return schedule(ctx, reduced);
  } catch {
    return SILENT;
  }
}

function schedule(ctx: AudioContext, reduced: boolean): CelebrationSound {
  const sources: AudioScheduledSourceNode[] = [];
  const master = ctx.createGain();
  master.gain.value = MASTER_GAIN;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  master.connect(limiter);
  limiter.connect(ctx.destination);

  const t0 = ctx.currentTime;
  const impact = IMPACT_AT_MS / 1000;
  const holdEnd = HOLD_MS / 1000;
  const end = (HOLD_MS + EXIT_MS) / 1000;

  const envelope = (peak: number, start: number, attack: number, dur: number) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0 + start);
    g.gain.linearRampToValueAtTime(peak, t0 + start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
    g.connect(master);
    return g;
  };

  const tone = (type: OscillatorType, hz: number, hzEnd: number, start: number, attack: number, dur: number, peak: number) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, t0 + start);
    if (hzEnd !== hz) osc.frequency.exponentialRampToValueAtTime(hzEnd, t0 + start + dur);
    osc.connect(envelope(peak, start, attack, dur));
    osc.start(t0 + start);
    osc.stop(t0 + start + dur + 0.05);
    sources.push(osc);
  };

  let noise: AudioBuffer | null = null;
  const hiss = (filterType: BiquadFilterType, fromHz: number, toHz: number, start: number, attack: number, dur: number, peak: number) => {
    noise ??= makeNoise(ctx);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(fromHz, t0 + start);
    filter.frequency.exponentialRampToValueAtTime(toHz, t0 + start + dur);
    src.connect(filter);
    filter.connect(envelope(peak, start, attack, dur));
    src.start(t0 + start, 0, dur + 0.05);
    sources.push(src);
  };

  if (!reduced) {
    // Riser into the slam.
    hiss('bandpass', 200, 5000, 0, impact - 0.05, impact, 0.5);
    tone('sine', 55, 260, 0, impact - 0.05, impact, 0.35);
    // Impact: a deep thud, a bright metallic clang and a crack.
    tone('sine', 120, 32, impact, 0.004, 1.2, 1);
    tone('sine', 62, 30, impact, 0.004, 0.9, 0.7);
    CLANG_PARTIALS.forEach(([ratio, dur, peak]) => tone('sine', CLANG_HZ * ratio, CLANG_HZ * ratio, impact, 0.002, dur, peak));
    hiss('lowpass', 9000, 500, impact, 0.002, 0.35, 0.55);
    // Sparkle pings with the spark burst.
    for (let i = 0; i < 18; i += 1) {
      const at = impact + 0.1 + Math.random() * 1.5;
      const hz = PING_HZ[Math.floor(Math.random() * PING_HZ.length)];
      tone('sine', hz, hz, at, 0.004, 0.35, 0.07);
    }
    // A shimmer arpeggio on each sheen sweep.
    for (const sweep of SHEEN_AT_MS) {
      PING_HZ.forEach((hz, i) => tone('sine', hz, hz, sweep / 1000 + 0.1 + i * 0.11, 0.006, 0.9, 0.06));
    }
    // Airy tail as it dissolves.
    hiss('lowpass', 3200, 700, holdEnd, 0.2, end - holdEnd, 0.16);
  }

  // Chime chord: each note doubled and slightly detuned so it shimmers.
  const chordAt = reduced ? 0.1 : impact + 0.03;
  CHORD_HZ.forEach((hz, i) => {
    const start = chordAt + i * 0.04;
    tone('triangle', hz, hz, start, 0.01, 2.4, 0.16);
    tone('sine', hz * 1.004, hz * 1.004, start, 0.01, 2.6, 0.1);
  });

  const stopAll = () => {
    for (const source of sources) {
      try { source.stop(); } catch { /* already stopped */ }
      try { source.disconnect(); } catch { /* already disconnected */ }
    }
    sources.length = 0;
  };

  return {
    skip: () => {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + SKIP_FADE_S);
        for (const source of sources) source.stop(now + SKIP_FADE_S + 0.02);
      } catch { /* the context is already gone */ }
    },
    dispose: () => {
      stopAll();
      try { master.disconnect(); limiter.disconnect(); } catch { /* already disconnected */ }
      window.clearTimeout(closeTimer);
      closeTimer = window.setTimeout(releaseCelebrationAudio, CLOSE_DELAY_MS);
    },
  };
}

function makeNoise(ctx: AudioContext): AudioBuffer {
  const length = Math.ceil(ctx.sampleRate * 2);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}
