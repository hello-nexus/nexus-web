import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXIT_MS, HOLD_MS, REDUCED_EXIT_MS, REDUCED_HOLD_MS } from './celebrationTiming';
import { fade, makeConfetti, makeSparks, makeStreaks, stepConfetti, stepSparks, streakProgress } from './celebrationParticles';
import { ProCelebration } from './ProCelebration';
import * as sound from './celebrationSound';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ language: 'en', t: (key: string) => key }) }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('ProCelebration', () => {
  it('shows the badge and plan name, recedes the app, then leaves on its own and calls onDone once', () => {
    const onDone = vi.fn();
    const onReveal = vi.fn();
    const { unmount } = render(<ProCelebration planName="Nexus Pro" onReveal={onReveal} onDone={onDone} />);
    expect(screen.getByRole('img', { name: 'PRO' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Nexus Pro' })).toBeInTheDocument();
    expect(document.documentElement.hasAttribute('data-pro-celebration')).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Nexus Pro' })).toBeInTheDocument();
    expect(onReveal).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(HOLD_MS); });
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute('data-pro-celebration')).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(EXIT_MS); });
    expect(onDone).toHaveBeenCalledTimes(1);
    unmount();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('Escape skips straight to the way out', () => {
    const onDone = vi.fn();
    const onReveal = vi.fn();
    render(<ProCelebration planName="Nexus Pro" onReveal={onReveal} onDone={onDone} />);
    act(() => { vi.advanceTimersByTime(300); });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onReveal).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(EXIT_MS); });
    expect(onDone).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(HOLD_MS * 2); });
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('a click or Enter on the overlay skips too, and there is no visible skip button', () => {
    const onReveal = vi.fn();
    render(<ProCelebration planName="Nexus Pro" onReveal={onReveal} onDone={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('Enter on the focused overlay skips', () => {
    const onReveal = vi.fn();
    render(<ProCelebration planName="Nexus Pro" onReveal={onReveal} onDone={() => {}} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Enter' });
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('removes the recede from the app and the timers when unmounted mid-play', () => {
    const onDone = vi.fn();
    const { unmount } = render(<ProCelebration planName="Nexus Pro" onDone={onDone} />);
    unmount();
    expect(document.documentElement.hasAttribute('data-pro-celebration')).toBe(false);
    act(() => { vi.advanceTimersByTime(HOLD_MS + EXIT_MS); });
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('sound wiring', () => {
  it('skips the sound on Escape and disposes it on unmount', () => {
    const skip = vi.fn();
    const dispose = vi.fn();
    vi.spyOn(sound, 'playCelebrationSound').mockReturnValue({ skip, dispose });
    const { unmount } = render(<ProCelebration planName="Nexus Pro" onDone={() => {}} />);
    expect(sound.playCelebrationSound).toHaveBeenCalledWith({ reduced: false });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(skip).toHaveBeenCalledTimes(1);
    expect(dispose).not.toHaveBeenCalled();
    unmount();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('asks for the reduced cue under reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const spy = vi.spyOn(sound, 'playCelebrationSound').mockReturnValue({ skip: () => {}, dispose: () => {} });
    render(<ProCelebration planName="Nexus Pro" onDone={() => {}} />);
    expect(spy).toHaveBeenCalledWith({ reduced: true });
  });
});

describe('reduced motion', () => {
  it('plays a short plain fade without receding the app', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const onDone = vi.fn();
    render(<ProCelebration planName="Nexus Pro" onDone={onDone} />);
    expect(screen.getByRole('img', { name: 'PRO' })).toBeInTheDocument();
    expect(document.documentElement.hasAttribute('data-pro-celebration')).toBe(false);
    act(() => { vi.advanceTimersByTime(REDUCED_HOLD_MS); });
    act(() => { vi.advanceTimersByTime(REDUCED_EXIT_MS); });
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe('particles', () => {
  it('sparks spread, fall and expire', () => {
    let sparks = makeSparks(50, () => 0.5);
    expect(sparks).toHaveLength(50);
    sparks = stepSparks(sparks, 0.1);
    expect(sparks[0].x).not.toBe(0);
    expect(fade(sparks[0].age, sparks[0].life)).toBeLessThan(1);
    expect(stepSparks(sparks, 10)).toEqual([]);
  });

  it('confetti tumbles: its flip and angle advance, then it expires', () => {
    const [piece] = makeConfetti(1, () => 0.5);
    const [next] = stepConfetti([piece], 0.1);
    expect(next.flip).toBeGreaterThan(piece.flip);
    expect(stepConfetti([piece], 10)).toEqual([]);
  });

  it('streaks travel inward and are only live inside their window', () => {
    const [streak] = makeStreaks(1, 500, () => 0.5);
    expect(streakProgress(streak, 0)).toBeNull();
    const mid = streakProgress(streak, streak.delay + streak.dur / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(streakProgress(streak, streak.delay + streak.dur + 1)).toBeNull();
  });
});
