import { useEffect, useRef, useState } from 'react';
import { ColorSwatchButton } from '../ColorSwatchButton/ColorSwatchButton';
import { HsvPicker } from '../HsvPicker/HsvPicker';
import { Popover } from '../Popover/Popover';

export interface ColorSwatchPickerProps {
  value: string;
  ariaLabel: string;
  onPreview?: (hex: string) => void;
  onCommit: (hex: string) => void;
  disabled?: boolean;
}

/** A color swatch that opens the shared HSV picker in a popover. */
export function ColorSwatchPicker({ value, ariaLabel, onPreview, onCommit, disabled }: ColorSwatchPickerProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const swatchRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The popover is portaled, so Tab from the swatch would not reach it: focus moves onto the
  // popover itself on open (not the hex field, which would raise a touch keyboard), and Tab
  // then reaches the field.
  useEffect(() => {
    if (!open) return undefined;
    // After paint: a portaled popover is hidden until it has measured its position.
    const frame = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  // Focus goes back to the swatch only for an Escape pressed inside the popover; an outside
  // click leaves focus where the user put it.
  const close = (e?: Event) => {
    const restore = e instanceof KeyboardEvent && !!panelRef.current?.contains(document.activeElement);
    setOpen(false);
    if (restore) swatchRef.current?.focus({ preventScroll: true });
  };
  return (
    <div ref={anchorRef}>
      <ColorSwatchButton ref={swatchRef} color={value} ariaLabel={ariaLabel} open={open} disabled={disabled} onClick={() => setOpen(o => !o)} />
      <Popover open={open} onClose={close} anchorRef={anchorRef} placement="bottom-end" portal ariaLabel={ariaLabel}>
        <div ref={panelRef} tabIndex={-1} style={{ outline: 'none' }}>
          <HsvPicker value={value} onPreview={hex => onPreview?.(hex)} onCommit={onCommit} />
        </div>
      </Popover>
    </div>
  );
}
