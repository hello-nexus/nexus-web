import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { EditableNumber } from '../Editable/EditableNumber';
import styles from './VerticalSlider.module.scss';

/*
 * Vertical sibling of Slider: filled track with the bottom at `min`, an
 * editable value above it. Built on a role="slider" element rather than a
 * rotated range input, because the kiosk's Chromium 83 has no writing-mode on
 * range inputs. Same callback contract as Slider: onChange for every step and
 * typed edit (`commit` true for a typed one), onCommit once at gesture end.
 */
export interface VerticalSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number, commit?: boolean) => void;
  onCommit?: (v: number) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

const PAGE_STEPS = 10;

export function VerticalSlider({ value, min, max, step = 1, onChange, onCommit, ariaLabel, disabled, className }: VerticalSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const latestRef = useRef(value);
  latestRef.current = value;
  const changedRef = useRef(false);
  const draggingRef = useRef(false);

  const snap = (v: number) => {
    const clamped = Math.min(max, Math.max(min, v));
    return Math.min(max, Math.max(min, Math.round((clamped - min) / step) * step + min));
  };
  const emit = (next: number) => {
    const v = snap(next);
    if (v === latestRef.current) return;
    latestRef.current = v;
    changedRef.current = true;
    onChange(v, false);
  };
  const commit = () => {
    if (!changedRef.current) return;
    changedRef.current = false;
    onCommit?.(latestRef.current);
  };

  const fromPointer = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    emit(min + ((rect.bottom - clientY) / rect.height) * (max - min));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button > 0) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    fromPointer(e.clientY);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) fromPointer(e.clientY);
  };
  const endDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    commit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || e.metaKey || e.ctrlKey || e.altKey) return;
    const cur = latestRef.current;
    let next: number | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = cur + step;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = cur - step;
    else if (e.key === 'PageUp') next = cur + step * PAGE_STEPS;
    else if (e.key === 'PageDown') next = cur - step * PAGE_STEPS;
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = max;
    if (next === null) return;
    e.preventDefault();
    emit(next);
  };

  const handleEditCommit = (next: number) => {
    changedRef.current = false;
    latestRef.current = next;
    onChange(next, true);
    onCommit?.(next);
  };

  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  return (
    <div className={`${styles.root} ${className ?? ''}`}>
      <EditableNumber value={value} min={min} max={max} step={step} onCommit={handleEditCommit}
        ariaLabel={ariaLabel} className={styles.value} disabled={disabled} />
      <div
        ref={trackRef}
        className={styles.track}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-disabled={disabled || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={onKeyDown}
        onKeyUp={e => { if (!e.metaKey && !e.ctrlKey) commit(); }}
      >
        <span className={styles.fill} style={{ height: `${pct}%` }} aria-hidden />
        <span className={styles.thumb} style={{ bottom: `${pct}%` }} aria-hidden />
      </div>
    </div>
  );
}
