import { EXIT_MS, HOLD_MS, IMPACT_AT_MS, SHEEN_AT_MS } from './celebrationTiming';

// Created on the Subscribe click (the gesture that lets it run) and used when the celebration starts.
let shared: AudioContext | null = null;
let idleTimer: number | undefined;
let closeTimer: number | undefined;

// A checkout that never completes gives the context back.
const IDLE_RELEASE_MS = 15 * 60 * 1000;
// A remount right after a dispose (StrictMode) reuses the context before this fires.
const CLOSE_DELAY_MS = 200;

const MASTER_GAIN = 0.3;
const REVERB_SECONDS = 2.2;
const REVERB_LEVEL = 0.55;
// The riser goes silent this long before the impact.
const GAP_S = 0.12;
// The riser's gain falls to zero over this long so the cut does not click.
const RISER_RELEASE_S = 0.02;
// The tail fades over this long when the cue is disposed.
const DISPOSE_FADE_S = 0.08;
const CHORD_HZ = [523.25, 659.25, 783.99, 1046.5];
// Inharmonic partials (ratio, decay s, peak) of a struck metal plate.
const CLANG_HZ = 480;
const CLANG_PARTIALS: readonly (readonly [number, number, number])[] = [[1, 1.2, 0.2], [2.76, 0.9, 0.18], [5.4, 0.6, 0.12], [8.93, 0.35, 0.08]];
const PING_HZ = [1046.5, 1318.5, 1568, 2093];
// Root, fifth and octave of the low power chord.
const BRAAM_HZ = [55, 82.41, 110];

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
  /** Stops every scheduled source and closes the context. */
  dispose: () => void;
}

const SILENT: CelebrationSound = { dispose: () => {} };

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
  limiter.threshold.value = -18;
  limiter.knee.value = 6;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.25;
  master.connect(limiter);
  limiter.connect(ctx.destination);

  const t0 = ctx.currentTime;
  const impact = IMPACT_AT_MS / 1000;
  const holdEnd = HOLD_MS / 1000;
  const end = (HOLD_MS + EXIT_MS) / 1000;

  // The hall: a decaying-noise impulse response that the clang, braam, chime and pings are sent through.
  let hall: GainNode | null = null;
  if (!reduced) {
    const convolver = ctx.createConvolver();
    convolver.buffer = makeImpulse(ctx, REVERB_SECONDS);
    hall = ctx.createGain();
    hall.gain.value = REVERB_LEVEL;
    hall.connect(convolver);
    convolver.connect(master);
  }

  const envelope = (peak: number, start: number, attack: number, dur: number, wet: boolean, out: AudioNode = master) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0 + start);
    g.gain.linearRampToValueAtTime(peak, t0 + start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
    g.connect(out);
    if (wet && hall) g.connect(hall);
    return g;
  };

  const tone = (type: OscillatorType, hz: number, hzEnd: number, start: number, attack: number, dur: number, peak: number, wet = false, out?: AudioNode) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, t0 + start);
    if (hzEnd !== hz) osc.frequency.exponentialRampToValueAtTime(hzEnd, t0 + start + dur);
    osc.connect(envelope(peak, start, attack, dur, wet, out));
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
    filter.connect(envelope(peak, start, attack, dur, false));
    src.start(t0 + start, 0, dur + 0.05);
    sources.push(src);
  };

  const sawVoice = (hz: number, hzEnd: number, cutFrom: number, cutTo: number, start: number, attack: number, dur: number, peak: number, wet: boolean) => {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2;
    filter.frequency.setValueAtTime(cutFrom, t0 + start);
    filter.frequency.exponentialRampToValueAtTime(cutTo, t0 + start + dur);
    filter.connect(envelope(peak, start, attack, dur, wet));
    for (const detune of [-9, 9]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.detune.value = detune;
      osc.frequency.setValueAtTime(hz, t0 + start);
      if (hzEnd !== hz) osc.frequency.exponentialRampToValueAtTime(hzEnd, t0 + start + dur);
      osc.connect(filter);
      osc.start(t0 + start);
      osc.stop(t0 + start + dur + 0.05);
      sources.push(osc);
    }
  };

  if (!reduced) {
    // Riser, silent for GAP_S before the impact.
    const riseEnd = impact - GAP_S;
    const rise = riseEnd - RISER_RELEASE_S;
    hiss('bandpass', 150, 6500, 0, rise, riseEnd, 0.5);
    sawVoice(70, 440, 250, 3200, 0, rise, riseEnd, 0.22, false);
    tone('sine', 50, 240, 0, rise, riseEnd, 0.3);

    // Impact: sub drop, a saturated thud, then the clang over a braam in the hall.
    tone('sine', 120, 40, impact, 0.004, 1.4, 0.8);
    const shaper = ctx.createWaveShaper();
    shaper.curve = saturationCurve(6);
    shaper.oversample = '2x';
    shaper.connect(master);
    tone('sine', 190, 48, impact, 0.002, 0.28, 0.7, false, shaper);
    hiss('lowpass', 9000, 500, impact, 0.002, 0.3, 0.45);
    CLANG_PARTIALS.forEach(([ratio, dur, peak]) => tone('sine', CLANG_HZ * ratio, CLANG_HZ * ratio, impact, 0.002, dur, peak, true));
    BRAAM_HZ.forEach(hz => sawVoice(hz, hz, 250, 900, impact, 0.35, 2.4, 0.16, true));

    // A few pings, and a chord arpeggio on each sheen sweep.
    for (let i = 0; i < 5; i += 1) {
      const hz = PING_HZ[Math.floor(Math.random() * PING_HZ.length)];
      tone('sine', hz, hz, impact + 0.2 + Math.random() * 1.4, 0.004, 0.5, 0.05, true);
    }
    for (const sweep of SHEEN_AT_MS) {
      CHORD_HZ.forEach((hz, i) => tone('sine', hz, hz, sweep / 1000 + 0.1 + i * 0.14, 0.01, 1.2, 0.06, true));
    }
    // Airy tail as it dissolves.
    hiss('lowpass', 3200, 600, holdEnd, 0.2, end - holdEnd, 0.16);
  }

  // Chime chord: each note doubled and slightly detuned so it shimmers.
  const chordAt = reduced ? 0.1 : impact + 0.03;
  CHORD_HZ.forEach((hz, i) => {
    const start = chordAt + i * 0.04;
    tone('triangle', hz, hz, start, 0.01, 2.4, 0.14, !reduced);
    tone('sine', hz * 1.004, hz * 1.004, start, 0.01, 2.6, 0.09, !reduced);
  });

  const stopAll = () => {
    for (const source of sources) {
      try { source.stop(); } catch { /* already stopped */ }
      try { source.disconnect(); } catch { /* already disconnected */ }
    }
    sources.length = 0;
  };

  return {
    dispose: () => {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + DISPOSE_FADE_S);
      } catch { /* the context is already gone */ }
      window.setTimeout(() => {
        stopAll();
        try { master.disconnect(); limiter.disconnect(); } catch { /* already disconnected */ }
      }, DISPOSE_FADE_S * 1000 + 20);
      window.clearTimeout(closeTimer);
      closeTimer = window.setTimeout(releaseCelebrationAudio, CLOSE_DELAY_MS);
    },
  };
}

function makeImpulse(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.ceil(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3);
  }
  return buffer;
}

function saturationCurve(amount: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i += 1) curve[i] = Math.tanh(((i / (curve.length - 1)) * 2 - 1) * amount);
  return curve;
}

function makeNoise(ctx: AudioContext): AudioBuffer {
  const length = Math.ceil(ctx.sampleRate * 2);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}
