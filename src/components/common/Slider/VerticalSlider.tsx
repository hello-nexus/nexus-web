import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { EditableNumber } from '../Editable/EditableNumber';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';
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
  /** Accessible name of the editable number, distinct from the slider's own. */
  valueLabel?: string;
  /** Spoken value (aria-valuetext) when it should say more than the bare number, e.g. with a unit. */
  valueText?: string;
  /** The fill past this value (in [min, max]) is dimmed, e.g. a schedule cap the value is set above. */
  fillCap?: number;
  /** A tick drawn on the track at this value, marking a secondary level such as the schedule cap. */
  marker?: number;
  /** Hover text for the marker tick. */
  markerTooltip?: string;
  disabled?: boolean;
  className?: string;
}

const PAGE_STEPS = 10;

/** A value at `pct` of the track's height, on the thumb's path (its centre stops half a thumb short of each end), as the horizontal Slider places its fill, thumb and marker. */
const onThumbPath = (pct: number) => `calc(var(--slider-thumb-size) / 2 + (100% - var(--slider-thumb-size)) * ${pct / 100})`;

export function VerticalSlider({ value, min, max, step = 1, onChange, onCommit, ariaLabel, valueLabel, valueText, fillCap, marker, markerTooltip, disabled, className }: VerticalSliderProps) {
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
    const thumb = parseFloat(getComputedStyle(trackRef.current!).getPropertyValue('--slider-thumb-size')) || 0;
    const travel = rect.height - thumb;
    if (travel <= 0) return;
    emit(min + ((rect.bottom - thumb / 2 - clientY) / travel) * (max - min));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button > 0 || e.isPrimary === false) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    fromPointer(e.clientY);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current && e.isPrimary !== false) fromPointer(e.clientY);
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

  const toPct = (v: number) => Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100));
  const pct = toPct(value);
  const capPct = fillCap != null && toPct(fillCap) < pct ? toPct(fillCap) : null;
  const markerPct = marker != null ? toPct(marker) : null;
  return (
    <div className={`${styles.root} ${className ?? ''}`}>
      <EditableNumber value={value} min={min} max={max} step={step} onCommit={handleEditCommit}
        ariaLabel={valueLabel ?? ariaLabel} className={styles.value} disabled={disabled} />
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
        aria-valuetext={valueText}
        aria-disabled={disabled || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={onKeyDown}
        onKeyUp={e => { if (!e.metaKey && !e.ctrlKey) commit(); }}
        // A key release that lands elsewhere (focus moved mid-gesture) would never commit; commit() is a no-op once committed.
        onBlur={commit}
      >
        {/* Dimmed to the value, bright up to the cap: the part past the cap is set but not effective. */}
        <span className={capPct != null ? styles.fillDim : styles.fill} style={{ height: onThumbPath(pct) }} aria-hidden />
        {capPct != null && <span className={styles.fill} style={{ height: onThumbPath(capPct) }} aria-hidden />}
        {markerPct != null && (
          markerTooltip ? (
            <HoverTooltip body={markerTooltip} side="left">
              <span className={styles.marker} style={{ bottom: onThumbPath(markerPct) }}><span className={styles.markerTick} aria-hidden /></span>
            </HoverTooltip>
          ) : (
            <span className={styles.marker} style={{ bottom: onThumbPath(markerPct) }}><span className={styles.markerTick} aria-hidden /></span>
          )
        )}
        <span className={styles.thumb} style={{ bottom: onThumbPath(pct) }} aria-hidden />
      </div>
    </div>
  );
}
