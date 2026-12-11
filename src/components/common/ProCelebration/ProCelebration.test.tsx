import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXIT_MS, HOLD_MS, REDUCED_EXIT_MS, REDUCED_HOLD_MS, makeBurst, particleAlpha, stepParticles } from './celebrationTiming';
import { ProCelebration } from './ProCelebration';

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

  it('a click or Enter on the overlay skips too', () => {
    const onReveal = vi.fn();
    render(<ProCelebration planName="Nexus Pro" onReveal={onReveal} onDone={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'account.billing.celebration.skip' }));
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
  it('a burst spreads and every particle expires', () => {
    let particles = makeBurst(50, () => 0.5);
    expect(particles).toHaveLength(50);
    particles = stepParticles(particles, 0.1);
    expect(particles[0].x).not.toBe(0);
    expect(particleAlpha(particles[0])).toBeLessThan(1);
    expect(stepParticles(particles, 10)).toEqual([]);
  });
});
