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
    fireEvent.pointerDown(slider, { clientY: 100, pointerId: 1, button: 0, isPrimary: true });
    expect(onChange).toHaveBeenLastCalledWith(50, false);
    fireEvent.pointerMove(slider, { clientY: 0, pointerId: 1, isPrimary: true });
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

  it('commits on blur when the key release never arrives, and only once', () => {
    const { slider, onCommit } = setup(50);
    fireEvent.keyDown(slider, { key: 'ArrowUp' });
    fireEvent.blur(slider);
    expect(onCommit).toHaveBeenCalledTimes(1);
    fireEvent.keyUp(slider, { key: 'ArrowUp' });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('ignores non-primary pointers', () => {
    const { slider, onChange } = setup(0);
    slider.getBoundingClientRect = () => ({ top: 0, bottom: 200, height: 200, left: 0, right: 10, width: 10, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(slider, { clientY: 100, pointerId: 2, button: 0, isPrimary: false });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('draws the schedule cap and marker, and speaks the value text', () => {
    const { container } = render(
      <VerticalSlider ariaLabel="Cap" valueText="80%" value={80} min={0} max={100} fillCap={50} marker={50} markerTooltip="Capped at 50" onChange={vi.fn()} />,
    );
    const slider = container.querySelector('[role="slider"]') as HTMLElement;
    expect(slider.getAttribute('aria-valuetext')).toBe('80%');
    expect(slider.querySelector('[class*="fillDim"]')).toBeTruthy();
    expect(slider.querySelector('[class*="marker"]')).toBeTruthy();
    expect((slider.querySelector('[class*="fillDim"]') as HTMLElement).style.height).toContain('* 0.8');
    expect((slider.querySelector('[class*="markerTick"]') as HTMLElement)).toBeTruthy();
    expect((slider.querySelector('[class*="marker"]') as HTMLElement).style.bottom).toContain('* 0.5');
    const fills = Array.from(slider.querySelectorAll('[class*="fill"]')) as HTMLElement[];
    expect(fills.some(f => !f.className.includes('fillDim') && f.style.height.includes('* 0.5'))).toBe(true);
  });

  it('names the number apart from the slider', () => {
    render(<VerticalSlider ariaLabel="Level" valueLabel="Level value" value={10} min={0} max={100} onChange={vi.fn()} />);
    expect(screen.getByRole('slider', { name: 'Level' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Level value' })).toBeTruthy();
  });
});
