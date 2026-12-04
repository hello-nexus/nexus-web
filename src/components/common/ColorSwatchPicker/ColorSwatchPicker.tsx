import { useRef, useState } from 'react';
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
  const [open, setOpen] = useState(false);
  return (
    <div ref={anchorRef}>
      <ColorSwatchButton color={value} ariaLabel={ariaLabel} open={open} disabled={disabled} onClick={() => setOpen(o => !o)} />
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} placement="bottom-end" portal ariaLabel={ariaLabel}>
        <HsvPicker value={value} onPreview={hex => onPreview?.(hex)} onCommit={onCommit} />
      </Popover>
    </div>
  );
}
