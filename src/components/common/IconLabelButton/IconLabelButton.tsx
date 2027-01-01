import { useEffect, useRef, type ReactNode } from 'react';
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
}

export function IconLabelButton({
  label,
  description,
  icon,
  active,
  disabled = false,
  className,
  title,
  ariaLabel,
  onPress,
  type = 'button',
  variant = 'default',
}: IconLabelButtonProps) {
  const pointerHandledRef = useRef(false);
  const pointerResetRef = useRef<number | null>(null);
  const touchEndCancelRef = useRef<{ el: HTMLButtonElement; cancel: (e: Event) => void } | null>(null);

  useEffect(() => () => {
    if (pointerResetRef.current != null) {
      window.clearTimeout(pointerResetRef.current);
    }
  }, []);

  const commit = () => {
    if (!disabled) onPress?.();
  };

  // The press can change what is under the finger; canceling this touch's
  // touchend stops its follow-up mouse events and click from landing there.
  // That also drops the mousedown that would move focus, so blur here instead.
  const cancelTouchFollowUps = (el: HTMLButtonElement) => {
    const prev = touchEndCancelRef.current;
    if (prev) prev.el.removeEventListener('touchend', prev.cancel);
    const cancel = (e: Event) => e.preventDefault();
    // On the button itself, so it still fires if the press unmounts it.
    el.addEventListener('touchend', cancel, { once: true });
    touchEndCancelRef.current = { el, cancel };
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused !== el) focused.blur();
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
      aria-pressed={active}
      aria-label={ariaLabel}
      disabled={disabled}
      onPointerUp={event => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        pointerHandledRef.current = true;
        clearPointerHandled();
        if (event.pointerType === 'touch') cancelTouchFollowUps(event.currentTarget);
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
