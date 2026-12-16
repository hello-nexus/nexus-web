// Host-owned native `<dialog>` opened via `showModal()` and portaled to
// `document.body` outside the sandboxed app tree.
//
// Platform guarantees:
// - `showModal()` places the dialog in the browser's top layer (no page content
//   of any z-index can paint above it) and makes the rest of the document inert.
// - A 700ms dwell timer keeps the confirm button disabled when the dialog opens
//   or becomes visible/focused again, preventing double-click or pointerdown-to-click
//   capture attacks.
// - Initial focus lands on Cancel (left); Enter does not auto-submit; Escape cancels;
//   focus returns to the previously focused element on close.
// - While open, acquires `acquireAssistDialogLock()` to block app-controlled
//   top-layer/portaled elements, and closes itself immediately if any other
//   element enters the top layer (fullscreen, modal dialog, or popover).

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { acquireAssistDialogLock } from '../assistDialogLock';
import { Button } from '../../components/common/Button/Button';
import { Notice } from '../../components/common/Notice/Notice';
import { useTranslation } from '../../lib/i18n';
import styles from './AssistTopLayerDialog.module.scss';

export const ASSIST_DIALOG_DWELL_MS = 700;

export interface AssistTopLayerDialogProps {
  open: boolean;
  title: string;
  message: string;
  bullets?: readonly string[];
  note?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  confirmDisabled?: boolean;
  cancelDisabled?: boolean;
  onConfirm: (e: ReactMouseEvent<HTMLButtonElement>) => void;
  onCancel: () => void;
  /** Optional custom dwell override for unit tests; defaults to ASSIST_DIALOG_DWELL_MS (700ms). */
  dwellMs?: number;
}

export function AssistTopLayerDialog({
  open,
  title,
  message,
  bullets,
  note,
  confirmLabel,
  cancelLabel,
  destructive = false,
  confirmDisabled = false,
  cancelDisabled = false,
  onConfirm,
  onCancel,
  dwellMs = ASSIST_DIALOG_DWELL_MS,
}: AssistTopLayerDialogProps) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pointerDownOnConfirmRef = useRef(false);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  const titleId = useId();
  const descId = useId();

  const [armed, setArmed] = useState(false);

  const armWithDwell = useCallback(() => {
    setArmed(false);
    pointerDownOnConfirmRef.current = false;
    return window.setTimeout(() => setArmed(true), dwellMs);
  }, [dwellMs]);

  // Open/close native <dialog> via showModal(), manage focus return, and hold top-layer lock.
  useEffect(() => {
    if (!open) {
      setArmed(false);
      pointerDownOnConfirmRef.current = false;
      return;
    }

    const dialog = dialogRef.current;
    if (!dialog) return;

    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    // Exit any active fullscreen element before opening our top-layer dialog.
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      void document.exitFullscreen().catch(() => {});
    }

    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }

    const releaseLock = acquireAssistDialogLock();

    cancelRef.current?.focus();

    let dwellTimer = armWithDwell();

    const disarm = () => {
      window.clearTimeout(dwellTimer);
      pointerDownOnConfirmRef.current = false;
      setArmed(false);
    };

    const resetDwell = () => {
      window.clearTimeout(dwellTimer);
      if (document.visibilityState === 'visible') {
        dwellTimer = armWithDwell();
      } else {
        pointerDownOnConfirmRef.current = false;
        setArmed(false);
      }
    };

    const handleVisibility = () => resetDwell();
    const handleFocus = () => resetDwell();
    const handleBlur = () => disarm();

    // If anything else reaches the top layer while we are open, close immediately.
    const closeIfCompeted = () => {
      onCancelRef.current();
    };

    const handleFullscreenChange = () => {
      if (document.fullscreenElement && document.fullscreenElement !== dialog) {
        closeIfCompeted();
      }
    };

    const handlePopoverToggle = (ev: Event) => {
      const target = ev.target;
      if (target instanceof HTMLElement && target !== dialog && !dialog.contains(target)) {
        try {
          if (target.matches(':popover-open')) closeIfCompeted();
        } catch {
          // Older engines without :popover-open selector support
        }
      }
    };

    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver((mutations) => {
          for (const m of mutations) {
            const target = m.target;
            if (target instanceof HTMLDialogElement && target !== dialog && target.open) {
              closeIfCompeted();
              return;
            }
          }
        })
      : null;
    observer?.observe(document.documentElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    });

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('toggle', handlePopoverToggle, true);

    return () => {
      window.clearTimeout(dwellTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('toggle', handlePopoverToggle, true);
      observer?.disconnect();
      releaseLock();

      if (dialog.open) {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
      }

      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open, armWithDwell]);

  if (!open) return null;

  const isConfirmDisabled = !armed || confirmDisabled;

  const content = (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={descId}
      data-assist-top-layer-dialog="true"
      onCancel={(e) => {
        e.preventDefault();
        if (!cancelDisabled) onCancel();
      }}
      onClick={(e) => {
        e.stopPropagation();
        // Backdrop click (directly on <dialog>, outside .surface) cancels.
        if (e.target === dialogRef.current && !cancelDisabled) {
          onCancel();
        }
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' && !cancelDisabled) {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <div className={styles.surface}>
        <h2 id={titleId} className={styles.title}>{title}</h2>
        <div id={descId} className={styles.body}>
          <p className={styles.message}>{message}</p>
          {bullets && bullets.length > 0 && (
            <ul className={styles.bullets}>
              {bullets.map((b, i) => <li key={i}>{b}</li>)}
            </ul>
          )}
          {note && <Notice tone="info" role="status">{note}</Notice>}
        </div>
        <div className={styles.actions}>
          <Button
            ref={cancelRef}
            type="button"
            tone="neutral"
            size="md"
            disabled={cancelDisabled}
            onClick={(e) => {
              e.stopPropagation();
              onCancel();
            }}
          >
            {cancelLabel ?? t('confirm.cancel')}
          </Button>
          <div className={styles.actionsEnd}>
            <Button
              ref={confirmRef}
              type="button"
              tone={destructive ? 'danger-solid' : 'accent'}
              size="md"
              disabled={isConfirmDisabled}
              onPointerDown={() => {
                if (!isConfirmDisabled) pointerDownOnConfirmRef.current = true;
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (isConfirmDisabled) return;
                // For pointer clicks (detail > 0), require pointerdown on this button
                // after the dwell armed so a drag/outside pointerdown cannot land here.
                if (e.detail > 0 && !pointerDownOnConfirmRef.current) return;
                pointerDownOnConfirmRef.current = false;
                onConfirm(e);
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </dialog>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
