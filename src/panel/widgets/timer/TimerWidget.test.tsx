import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelConfigValue, PanelWidget } from '../../types';
import { TimerWidget } from './TimerWidget';

function timerWidget(config?: Record<string, PanelConfigValue>): PanelWidget {
  return { id: 'timer-1', type: 'timer', size: '2x2', col: 0, row: 0, config };
}

// Each stepper renders its value between its increase and decrease buttons.
function pickerValues(): string[] {
  return screen.getAllByRole('button', { name: 'panel.widget.timer.increase' })
    .map(btn => btn.nextElementSibling?.textContent ?? '');
}

describe('TimerWidget duration', () => {
  // jsdom's play() returns undefined; the Start tap primes the alarm with it.
  beforeEach(() => { vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined); });
  afterEach(() => vi.restoreAllMocks());

  it('defaults to 5 minutes when no duration is saved', () => {
    render(<TimerWidget widget={timerWidget()} />);
    expect(pickerValues()).toEqual(['00', '05', '00']);
  });

  it('restores the saved duration on mount', () => {
    render(<TimerWidget widget={timerWidget({ duration: 3600 + 2 * 60 + 3 })} />);
    expect(pickerValues()).toEqual(['01', '02', '03']);
  });

  it('falls back to 5 minutes for an invalid saved duration', () => {
    render(<TimerWidget widget={timerWidget({ duration: -4 })} />);
    expect(pickerValues()).toEqual(['00', '05', '00']);
  });

  it('restores the longest pickable duration and rejects one past it', () => {
    const { unmount } = render(<TimerWidget widget={timerWidget({ duration: 86399 })} />);
    expect(pickerValues()).toEqual(['23', '59', '59']);
    unmount();
    render(<TimerWidget widget={timerWidget({ duration: 86400 })} />);
    expect(pickerValues()).toEqual(['00', '05', '00']);
  });

  it('saves the duration when Start is pressed, not on each step', () => {
    const onUpdate = vi.fn();
    render(<TimerWidget widget={timerWidget()} onUpdate={onUpdate} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'panel.widget.timer.increase' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'panel.widget.timer.increase' })[1]);
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'panel.stopwatch.start' }));
    expect(onUpdate).toHaveBeenCalledWith({ duration: 3600 + 6 * 60 });
  });

  it('does not save again when the started duration is already saved', () => {
    const onUpdate = vi.fn();
    render(<TimerWidget widget={timerWidget({ duration: 90 })} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole('button', { name: 'panel.stopwatch.start' }));
    expect(onUpdate).not.toHaveBeenCalled();
  });
});
