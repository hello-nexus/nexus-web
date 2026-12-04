import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { Popover } from './Popover';
import { useModalA11y } from '../Overlay/useModalA11y';
import { resetModalStackForTests } from '../Overlay/modalStack';

function Host({ onSheetClose, decline = false }: { onSheetClose: () => void; decline?: boolean }) {
  const sheet = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(true);
  useModalA11y({ open: true, onClose: onSheetClose, containerRef: sheet, lockBackground: false, restoreFocus: false });
  return (
    <div ref={sheet}>
      <button type="button">first</button>
      <div ref={anchor}>
        <button type="button">swatch</button>
        <Popover open={open} onClose={() => { if (decline) return false; setOpen(false); return undefined; }} anchorRef={anchor} portal ariaLabel="picker">
          <input aria-label="hex" />
        </Popover>
      </div>
      <button type="button">last</button>
    </div>
  );
}

afterEach(resetModalStackForTests);

describe('Popover inside a modal', () => {
  it('leaves Escape to the modal when onClose declines to close', () => {
    const onSheetClose = vi.fn();
    render(<Host onSheetClose={onSheetClose} decline />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onSheetClose).toHaveBeenCalledTimes(1);
  });

  it('takes the first Escape, leaving the modal for the second', () => {
    const onSheetClose = vi.fn();
    render(<Host onSheetClose={onSheetClose} />);
    expect(screen.getByRole('dialog', { name: 'picker' })).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'picker' })).toBeNull();
    expect(onSheetClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onSheetClose).toHaveBeenCalledTimes(1);
  });

  it('counts the popover in the Tab cycle: no wrap at the last modal control, wrap after the popover', () => {
    render(<Host onSheetClose={vi.fn()} />);
    screen.getByText('last').focus();
    // Not the boundary any more: the browser's own order carries focus on into the popover.
    expect(fireEvent.keyDown(document.activeElement as Element, { key: 'Tab' })).toBe(true);

    screen.getByLabelText('hex').focus();
    expect(fireEvent.keyDown(document.activeElement as Element, { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('first'));
  });
});
