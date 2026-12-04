import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VerticalSlider } from './VerticalSlider';

function setup(value = 50) {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  render(<VerticalSlider ariaLabel="Level" value={value} min={0} max={100} step={1} onChange={onChange} onCommit={onCommit} />);
  const slider = screen.getByRole('slider', { name: 'Level' });
  return { slider, onChange, onCommit };
}

describe('VerticalSlider', () => {
  it('exposes a vertical slider with its range and value', () => {
    const { slider } = setup(40);
    expect(slider.getAttribute('aria-orientation')).toBe('vertical');
    expect(slider.getAttribute('aria-valuemin')).toBe('0');
    expect(slider.getAttribute('aria-valuemax')).toBe('100');
    expect(slider.getAttribute('aria-valuenow')).toBe('40');
  });

  it('steps with arrows, jumps with PageUp and commits once on key up', () => {
    const { slider, onChange, onCommit } = setup(50);
    fireEvent.keyDown(slider, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith(51, false);
    fireEvent.keyUp(slider, { key: 'ArrowUp' });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenLastCalledWith(51);
    fireEvent.keyDown(slider, { key: 'PageDown' });
    expect(onChange).toHaveBeenLastCalledWith(41, false);
  });

  it('clamps at the ends', () => {
    const { slider, onChange } = setup(100);
    fireEvent.keyDown(slider, { key: 'ArrowUp' });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith(0, false);
  });

  it('maps a drag to the track with the bottom as the minimum and commits on release', () => {
    const { slider, onChange, onCommit } = setup(0);
    slider.getBoundingClientRect = () => ({ top: 0, bottom: 200, height: 200, left: 0, right: 10, width: 10, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(slider, { clientY: 100, pointerId: 1, button: 0 });
    expect(onChange).toHaveBeenLastCalledWith(50, false);
    fireEvent.pointerMove(slider, { clientY: 0, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(100, false);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider, { pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenLastCalledWith(100);
  });

  it('commits a typed value straight away', () => {
    const { onChange, onCommit } = setup(10);
    fireEvent.click(screen.getByRole('button', { name: 'Level' }));
    const input = screen.getByRole('spinbutton');
    fireEvent.change(input, { target: { value: '75' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith(75, true);
    expect(onCommit).toHaveBeenLastCalledWith(75);
  });
});
