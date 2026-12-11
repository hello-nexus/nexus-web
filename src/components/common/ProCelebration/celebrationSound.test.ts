import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playCelebrationSound, primeCelebrationAudio, releaseCelebrationAudio } from './celebrationSound';

interface FakeNode { connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }

function installAudioContext(state: 'running' | 'suspended') {
  const sources: { stop: ReturnType<typeof vi.fn> }[] = [];
  const param = () => ({
    value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(),
  });
  const node = (): FakeNode => ({ connect: vi.fn(), disconnect: vi.fn() });
  const created = { oscillators: 0, noises: 0, contexts: 0 };
  const close = vi.fn(async () => {});
  class FakeContext {
    state = state;
    currentTime = 0;
    sampleRate = 8000;
    destination = node();
    resume = vi.fn(async () => {});
    close = close;
    constructor() { created.contexts += 1; }
    createGain() { return { ...node(), gain: param() }; }
    createDynamicsCompressor() { return { ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }; }
    createBiquadFilter() { return { ...node(), type: 'lowpass', Q: param(), frequency: param() }; }
    createBuffer(_c: number, length: number) { return { getChannelData: () => new Float32Array(length) }; }
    createOscillator() {
      created.oscillators += 1;
      const o = { ...node(), type: 'sine', frequency: param(), start: vi.fn(), stop: vi.fn() };
      sources.push(o);
      return o;
    }
    createBufferSource() {
      created.noises += 1;
      const o = { ...node(), buffer: null, start: vi.fn(), stop: vi.fn() };
      sources.push(o);
      return o;
    }
  }
  vi.stubGlobal('AudioContext', FakeContext);
  return { sources, created, close };
}

// The module keeps one shared context; releasing it isolates the tests.
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { releaseCelebrationAudio(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('celebration sound', () => {
  it('does nothing and does not throw when AudioContext is missing', () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(() => primeCelebrationAudio()).not.toThrow();
    const sound = playCelebrationSound({ reduced: false });
    expect(() => { sound.skip(); sound.dispose(); }).not.toThrow();
  });

  it('stays silent when the context is still suspended', () => {
    const fake = installAudioContext('suspended');
    primeCelebrationAudio();
    const sound = playCelebrationSound({ reduced: false });
    expect(fake.sources).toHaveLength(0);
    expect(() => { sound.skip(); sound.dispose(); }).not.toThrow();
  });

  it('never throws when the context constructor does', () => {
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('blocked'); } });
    expect(() => primeCelebrationAudio()).not.toThrow();
    expect(() => playCelebrationSound({ reduced: false })).not.toThrow();
  });

  it('plays the full cue, skip stops every source, dispose closes the context', () => {
    const fake = installAudioContext('running');
    primeCelebrationAudio();
    const sound = playCelebrationSound({ reduced: false });
    expect(fake.created.noises).toBeGreaterThan(0);
    expect(fake.sources.length).toBeGreaterThan(8);
    sound.skip();
    for (const source of fake.sources) expect(source.stop).toHaveBeenCalledWith(expect.any(Number));
    for (const source of fake.sources) source.stop.mockClear();
    sound.dispose();
    for (const source of fake.sources) expect(source.stop).toHaveBeenCalled();
    expect(fake.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(fake.close).toHaveBeenCalledTimes(1);
  });

  it('reduced motion plays only the chime: no noise whoosh or riser', () => {
    const fake = installAudioContext('running');
    primeCelebrationAudio();
    playCelebrationSound({ reduced: true });
    expect(fake.created.noises).toBe(0);
    expect(fake.created.oscillators).toBe(8);
  });

  it('a play right after a dispose (a remount) still has its context and sound', () => {
    const fake = installAudioContext('running');
    primeCelebrationAudio();
    playCelebrationSound({ reduced: false }).dispose();
    const before = fake.sources.length;
    playCelebrationSound({ reduced: false });
    vi.advanceTimersByTime(100);
    expect(fake.sources.length).toBeGreaterThan(before);
    expect(fake.close).not.toHaveBeenCalled();
  });

  it('gives the context back when a primed checkout never plays', () => {
    const fake = installAudioContext('running');
    primeCelebrationAudio();
    vi.advanceTimersByTime(16 * 60 * 1000);
    expect(fake.close).toHaveBeenCalledTimes(1);
  });

  it('reuses one context across primes', () => {
    const fake = installAudioContext('running');
    primeCelebrationAudio();
    primeCelebrationAudio();
    expect(fake.created.contexts).toBe(1);
  });
});
