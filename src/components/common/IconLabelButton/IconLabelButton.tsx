import { useEffect, useRef, type ReactNode } from 'react';
import { useReadOnly } from '../../../lib/readOnlyContext';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';
import styles from './IconLabelButton.module.scss';

export interface IconLabelButtonProps {
  label?: ReactNode;
  /** Secondary line under the label (e.g. what a preset does). Sized by the
   *  --icon-label-desc-size token. */
  description?: ReactNode;
  icon?: ReactNode;
  active?: boolean;
  disabled?: boolean;
  className?: string;
  title?: string;
  ariaLabel?: string;
  onPress?: () => void;
  type?: 'button' | 'submit' | 'reset';
  /** 'bare' drops the resting fill and border - glyph only, neutral square on hover/ON. */
  variant?: 'default' | 'bare';
  /** Opts a non-mutating button (navigation/filter/dismiss) out of global read-only disabling. */
  allowInReadOnly?: boolean;
}

export function IconLabelButton({
  label,
  description,
  icon,
  active,
  disabled: disabledProp = false,
  className,
  title,
  ariaLabel,
  onPress,
  type = 'button',
  variant = 'default',
  allowInReadOnly = false,
}: IconLabelButtonProps) {
  const readOnly = useReadOnly();
  const disabled = disabledProp || (readOnly && !allowInReadOnly);
  const pointerHandledRef = useRef(false);
  const pointerResetRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (pointerResetRef.current != null) {
      window.clearTimeout(pointerResetRef.current);
    }
  }, []);

  const commit = () => {
    if (!disabled) onPress?.();
  };

  const clearPointerHandled = () => {
    if (pointerResetRef.current != null) {
      window.clearTimeout(pointerResetRef.current);
    }
    pointerResetRef.current = window.setTimeout(() => {
      pointerHandledRef.current = false;
      pointerResetRef.current = null;
    }, 250);
  };

  const btn = (
    <button
      type={type}
      className={`${styles.button} ${variant === 'bare' ? styles.bare : ''} ${className ?? ''}`}
      data-active={active ? 'true' : undefined}
      data-assist-allow={allowInReadOnly ? 'true' : undefined}
      aria-pressed={active}
      aria-label={ariaLabel}
      disabled={disabled}
      onPointerUp={event => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        pointerHandledRef.current = true;
        clearPointerHandled();
        commit();
      }}
      onClick={() => {
        if (pointerHandledRef.current) {
          pointerHandledRef.current = false;
          return;
        }
        commit();
      }}
    >
      {icon && <span className={styles.icon}>{icon}</span>}
      {label != null && label !== '' && <span className={styles.label}>{label}</span>}
      {description != null && description !== '' && <span className={styles.description}>{description}</span>}
    </button>
  );
  return title ? <HoverTooltip body={title} side="top">{btn}</HoverTooltip> : btn;
}
