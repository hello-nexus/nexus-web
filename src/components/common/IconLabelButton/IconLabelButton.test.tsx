import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { IconLabelButton } from './IconLabelButton';

function touchEnd(target: Element): boolean {
  const e = new Event('touchend', { bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

describe('IconLabelButton pointer activation', () => {
  it('cancels the touchend of the touch it acts on, so that touch sends no click', () => {
    const onPress = vi.fn();
    render(<IconLabelButton label="Add" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Add' });
    fireEvent.pointerUp(button, { pointerType: 'touch' });
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(touchEnd(button.querySelector('span') ?? button)).toBe(true);
    // Only that touch: the next touchend is left alone.
    expect(touchEnd(button)).toBe(false);
  });

  it('cancels it even when the press removes the button', () => {
    function Host() {
      const [shown, setShown] = useState(true);
      return shown ? <IconLabelButton label="Open" onPress={() => setShown(false)} /> : null;
    }
    render(<Host />);
    const button = screen.getByRole('button', { name: 'Open' });
    fireEvent.pointerUp(button, { pointerType: 'touch' });
    expect(button.isConnected).toBe(false);
    expect(touchEnd(button)).toBe(true);
  });

  it('leaves a mouse release and its click as they were', () => {
    const onPress = vi.fn();
    render(<IconLabelButton label="Add" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Add' });
    fireEvent.pointerUp(button, { pointerType: 'mouse', button: 0 });
    expect(touchEnd(button)).toBe(false);
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('IconLabelButton touch focus', () => {
  it('blurs a focused input on a touch press, as the canceled mousedown would have', () => {
    const onBlur = vi.fn();
    render(<><input aria-label="Name" onBlur={onBlur} /><IconLabelButton label="Done" onPress={() => {}} /></>);
    const input = screen.getByRole('textbox', { name: 'Name' });
    input.focus();
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Done' }), { pointerType: 'touch' });
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(input);
  });

  it('keeps one pending touchend cancel per button', () => {
    render(<IconLabelButton label="Add" onPress={() => {}} />);
    const button = screen.getByRole('button', { name: 'Add' });
    const remove = vi.spyOn(button, 'removeEventListener');
    fireEvent.pointerUp(button, { pointerType: 'touch' });
    fireEvent.pointerUp(button, { pointerType: 'touch' });
    expect(remove).toHaveBeenCalledWith('touchend', expect.any(Function));
    expect(touchEnd(button)).toBe(true);
    expect(touchEnd(button)).toBe(false);
  });
});
