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
  const wasOpenRef = useRef(false);
  const [open, setOpen] = useState(false);
  // The popover is portaled, so Tab from the swatch would not reach it: focus moves in on
  // open and back to the swatch on close.
  useEffect(() => {
    let frame = 0;
    if (open) {
      // After paint: a portaled popover is hidden until it has measured its position.
      frame = requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true }));
    } else if (wasOpenRef.current) {
      swatchRef.current?.focus();
    }
    wasOpenRef.current = open;
    return () => cancelAnimationFrame(frame);
  }, [open]);
  return (
    <div ref={anchorRef}>
      <ColorSwatchButton ref={swatchRef} color={value} ariaLabel={ariaLabel} open={open} disabled={disabled} onClick={() => setOpen(o => !o)} />
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} placement="bottom-end" portal ariaLabel={ariaLabel}>
        <div ref={panelRef}>
          <HsvPicker value={value} onPreview={hex => onPreview?.(hex)} onCommit={onCommit} />
        </div>
      </Popover>
    </div>
  );
}
