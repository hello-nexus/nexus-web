import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from '../../../lib/i18n';
import { Overlay } from '../Overlay/Overlay';
import { Button } from '../Button/Button';
import { useStackOnOverflow } from '../ConfirmModal/useStackOnOverflow';
import styles from './PromptModal.module.scss';

interface PromptModalProps {
  open: boolean;
  title: string;
  message?: string;
  placeholder?: string;
  initialValue?: string;
  maxLength?: number;
  /** Lets an empty value be confirmed (onConfirm gets the empty string) instead of cancelling, for a field whose empty state means "use the default". */
  allowEmpty?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  /**
   * Sync validator. Return an error string to block submit and display
   * inline, or null/undefined when the value is acceptable. Runs live as
   * the user types and again on submit.
   */
  validate?: (value: string) => string | null | undefined;
  /** An error owned by the caller (a rejection that arrives after submit); shown through the same slot and blocks submit while set. */
  error?: string | null;
  /** Fires with the new value on every edit. */
  onValueChange?: (value: string) => void;
  /**
   * May return (or resolve to) an error string instead of committing - the
   * modal stays open and displays it immediately, through the same slot as
   * `validate`. Used for a server-side rejection (e.g. a 409 name collision)
   * that a synchronous `validate` can't catch. A void/undefined result is a
   * normal commit; the caller is responsible for closing the modal.
   */
  onConfirm: (value: string) => void | string | null | undefined | Promise<void | string | null | undefined>;
  onCancel: () => void;
  /**
   * Extra button between Cancel and the primary. Shares `validate` and the
   * error slot with the primary; `disabled` adds its own rule over the current
   * value. Enter never triggers it.
   */
  secondary?: {
    label: string;
    onClick: (value: string) => void | string | null | undefined | Promise<void | string | null | undefined>;
    disabled?: (value: string) => boolean;
  };
}

/**
 * In-app text-input modal. Replaces window.prompt so the look is themed and
 * consistent across macOS / Linux / Windows (WKWebView, Edge kiosk, and
 * browsers all suppress or restyle native prompts differently). Composes
 * Overlay with variant="alert" so it inherits the centered backdrop blur,
 * Esc-cancel, and Enter-submit wiring used by ConfirmModal.
 */
export function PromptModal({
  open,
  title,
  message,
  placeholder,
  initialValue = '',
  maxLength,
  allowEmpty = false,
  confirmLabel,
  cancelLabel,
  validate,
  error: externalError,
  onValueChange,
  onConfirm,
  onCancel,
  secondary,
}: PromptModalProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const errorId = useId();
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Bumped on every open-transition so a still-pending onConfirm from a
  // cancelled-then-reopened cycle can't land its error on the new session.
  const attemptRef = useRef(0);
  const actionsRef = useRef<HTMLDivElement>(null);
  useStackOnOverflow(actionsRef, styles.stacked, open);

  useEffect(() => {
    if (!open) return;
    // Reset form state when the modal transitions from closed -> open. The
    // caller may pass a new initialValue between open cycles; we can't
    // useMemo this because the user then types into `value`.

    attemptRef.current += 1;
    setValue(initialValue);
    setError(null);
    setSubmitting(false);
    // Defer focus to the next frame so the Overlay surface has mounted.
    const handle = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(handle);
  }, [open, initialValue]);

  if (!open) return null;

  const submit = (commit: typeof onConfirm = onConfirm) => {
    // Enter reaches here without the disabled button, so the caller's error blocks it too.
    if (submitting || externalError) return;
    const trimmed = value;
    if (validate) {
      const err = validate(trimmed);
      if (err) {
        setError(err);
        return;
      }
    }
    if (!allowEmpty && !trimmed.trim()) {
      // Don't fire onConfirm for empty input - cancel instead so the caller
      // doesn't have to defensively trim+check.
      onCancel();
      return;
    }
    const result = commit(trimmed);
    if (result instanceof Promise) {
      const attempt = attemptRef.current;
      setSubmitting(true);
      result.then(err => {
        if (attemptRef.current !== attempt) return; // superseded by a later open cycle
        setSubmitting(false);
        if (err) setError(err);
      }).catch(() => {
        if (attemptRef.current !== attempt) return;
        setSubmitting(false);
      });
      return;
    }
    if (result) setError(result);
  };

  const handleChange = (next: string) => {
    setValue(next);
    onValueChange?.(next);
    if (!validate) return;
    const err = validate(next);
    setError(err ?? null);
  };

  const shownError = externalError || error;
  const isInvalid = shownError != null;
  const submitDisabled = isInvalid || (!allowEmpty && !value.trim()) || submitting;

  return (
    <Overlay open={open} onClose={onCancel} variant="alert" onEnter={() => submit()}
      backdropClassName={styles.backdrop} className={styles.modal} ariaLabel={title}>
      <h2 id={inputId + '-title'} className={styles.title}>{title}</h2>
      <div className={styles.fieldWrap}>
        {message && <label htmlFor={inputId} className={styles.message}>{message}</label>}
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => handleChange(e.target.value)}
          className={styles.input}
          aria-invalid={isInvalid || undefined}
          aria-describedby={isInvalid ? errorId : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        {isInvalid && <p id={errorId} className={styles.error} role="alert">{shownError}</p>}
      </div>
      <div ref={actionsRef} className={styles.actions}>
        <Button tone="neutral" size="md" onClick={onCancel}>
          {cancelLabel ?? t('confirm.cancel')}
        </Button>
        <div className={styles.actionsEnd}>
        {secondary && (
          <Button tone="neutral" size="md" onClick={() => submit(secondary.onClick)}
            disabled={submitDisabled || !!secondary.disabled?.(value)}>
            {secondary.label}
          </Button>
        )}
        <Button tone="accent" size="md" onClick={() => submit()} disabled={submitDisabled}>
          {confirmLabel ?? t('confirm.ok')}
        </Button>
        </div>
      </div>
    </Overlay>
  );
}
