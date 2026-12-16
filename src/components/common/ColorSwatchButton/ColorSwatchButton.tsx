import { forwardRef } from 'react';
import { useReadOnly } from '../../../lib/readOnlyContext';
import styles from './ColorSwatchButton.module.scss';

export interface ColorSwatchButtonProps {
  /** The picked color, painted as the button's fill. */
  color: string;
  ariaLabel: string;
  /** The picker this button opens is showing. */
  open?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * The standard trigger for a picked color on a setting row: a small rectangle
 * filled with the color that opens a picker. Never a dot.
 */
export const ColorSwatchButton = forwardRef<HTMLButtonElement, ColorSwatchButtonProps>(
  function ColorSwatchButton({ color, ariaLabel, open = false, disabled: disabledProp, onClick }, ref) {
    const readOnly = useReadOnly();
    const disabled = disabledProp || readOnly;
    return (
      <button
        ref={ref}
        type="button"
        className={`${styles.swatch} ${open ? styles.open : ''}`}
        style={{ backgroundColor: color }}
        disabled={disabled}
        onClick={disabled ? undefined : onClick}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
      />
    );
  },
);
