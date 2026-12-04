import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { formatDate, type DateFormat } from '../../../lib/units';
import { MonthGrid } from '../MonthGrid/MonthGrid';
import { useTileBounds } from '../TileBounds/TileBounds';
import { fitToBounds, popupBounds } from '../TileBounds/tileBoundsGeometry';
import styles from './DatePicker.module.scss';

const POPUP_MIN_WIDTH = 260;
const VIEWPORT_MARGIN = 8;
// Gap between trigger and popup; must match the .popup offset in DatePicker.module.scss.
const POPUP_OFFSET = 6;
// Both vertical borders of .popup, which scrollHeight excludes.
const POPUP_BORDER_TOTAL = 2;

interface VerticalPlacement {
  above: boolean;
  maxHeight?: number;
}

interface VerticalBounds {
  top: number;
  bottom: number;
}

/**
 * Opens below when it fits, else above when it fits, else on the roomier side
 * with the height capped. Bounds are the visible area the popup may occupy.
 */
export function placePopupVertically(
  triggerTop: number,
  triggerBottom: number,
  popupHeight: number,
  bounds: VerticalBounds,
): VerticalPlacement {
  const below = bounds.bottom - triggerBottom - POPUP_OFFSET - VIEWPORT_MARGIN;
  const above = triggerTop - bounds.top - POPUP_OFFSET - VIEWPORT_MARGIN;
  if (popupHeight <= below) return { above: false };
  if (popupHeight <= above) return { above: true };
  return below >= above
    ? { above: false, maxHeight: Math.max(below, 0) }
    : { above: true, maxHeight: Math.max(above, 0) };
}

/** The viewport (or the hosting tile) narrowed to the nearest scrolling ancestor, which clips the popup. */
function visibleBounds(el: HTMLElement, outer: VerticalBounds): VerticalBounds {
  const bounds = { top: outer.top, bottom: outer.bottom };
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'hidden') {
      const r = node.getBoundingClientRect();
      bounds.top = Math.max(bounds.top, r.top);
      bounds.bottom = Math.min(bounds.bottom, r.bottom);
      break;
    }
  }
  return bounds;
}

interface DatePickerProps {
  /** ISO date string YYYY-MM-DD, or '' for no date (the trigger then shows `placeholder` and the popup opens on the current month). */
  value: string;
  /** Shown dimmed in the trigger while `value` is empty. */
  placeholder?: string;
  /** Upper bound (inclusive), ISO YYYY-MM-DD. Defaults to no limit. */
  max?: string;
  /** Lower bound (inclusive), ISO YYYY-MM-DD. Defaults to no limit. */
  min?: string;
  onChange: (iso: string) => void;
  /** Accessible label for the trigger. */
  ariaLabel?: string;
}

export function DatePicker({ value, placeholder, max, min, onChange, ariaLabel }: DatePickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(monthOfValue(value));
  const [alignRight, setAlignRight] = useState(false);
  const [vertical, setVertical] = useState<VerticalPlacement>({ above: false });
  const tileBounds = useTileBounds();
  const wrapRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setViewMonth(monthOfValue(value));
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setAlignRight(false);
      setVertical({ above: false });
      return;
    }
    const compute = () => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      const outer = popupBounds(tileBounds?.current);
      const popupEl = popupRef.current;
      // Inside a tile the popup shrinks to the tile and scrolls, and slides back in if it starts past an edge.
      if (tileBounds && popupEl) {
        popupEl.style.transform = '';
        fitToBounds(popupEl, outer, VIEWPORT_MARGIN, true);
        const pr = popupEl.getBoundingClientRect();
        let dx = pr.right > outer.right - VIEWPORT_MARGIN ? outer.right - VIEWPORT_MARGIN - pr.right : 0;
        if (pr.left + dx < outer.left + VIEWPORT_MARGIN) dx = outer.left + VIEWPORT_MARGIN - pr.left;
        if (dx) popupEl.style.transform = `translateX(${dx}px)`;
      }
      setAlignRight(rect.left + POPUP_MIN_WIDTH > outer.right - VIEWPORT_MARGIN);
      const popup = popupRef.current;
      if (popup) {
        const next = placePopupVertically(
          rect.top,
          rect.bottom,
          popup.scrollHeight + POPUP_BORDER_TOTAL,
          visibleBounds(wrap, outer),
        );
        // fitToBounds rewrites max-height from the tile on every pass, so the room above or below the trigger
        // has to be applied here too or it is lost and the popup's top slides out of the tile.
        if (tileBounds && popupEl && next.maxHeight !== undefined) {
          const tileCap = parseFloat(popupEl.style.maxHeight);
          popupEl.style.maxHeight = `${Number.isFinite(tileCap) ? Math.min(tileCap, next.maxHeight) : next.maxHeight}px`;
        }
        setVertical(prev => (prev.above === next.above && prev.maxHeight === next.maxHeight ? prev : next));
      }
    };
    compute();
    window.addEventListener('resize', compute);
    // Capture phase: scroll does not bubble, and the clipping ancestor is not the window.
    window.addEventListener('scroll', compute, true);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(compute);
    if (popupRef.current) observer?.observe(popupRef.current);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
      observer?.disconnect();
    };
  }, [open, viewMonth, tileBounds]);

  const [viewYear, viewMonthNumber] = viewMonth.split('-').map(Number);
  const viewMonthIndex = viewMonthNumber - 1;
  const todayIso = useMemo(() => isoToday(), []);

  const shiftMonth = (delta: number) => {
    const [y, m] = viewMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setViewMonth(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
  };

  const pick = (iso: string) => {
    if (max && iso > max) return;
    if (min && iso < min) return;
    onChange(iso);
    setOpen(false);
  };

  const { dateFormat } = useUnitPrefs();
  const displayLabel = useMemo(() => formatDisplay(value, dateFormat), [value, dateFormat]);
  const monthLabel = useMemo(() => formatMonth(viewMonth), [viewMonth]);

  const canGoNext = !max || monthEnd(viewMonth) < max || viewMonth < max.slice(0, 7);
  const canGoPrev = !min || monthStart(viewMonth) > min || viewMonth > min.slice(0, 7);

  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      onKeyDown={e => { if (e.key === 'Enter') e.stopPropagation(); }}
    >
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setOpen(v => !v)}
        aria-label={ariaLabel}
        aria-expanded={open}
      >
        <span className={`${styles.triggerText}${displayLabel ? '' : ` ${styles.triggerPlaceholder}`}`}>{displayLabel || placeholder}</span>
        <Calendar className={styles.triggerIcon} size={14} />
      </button>

      {open && (
        <div
          ref={popupRef}
          className={`${styles.popup}${alignRight ? ` ${styles.popupAlignRight}` : ''}${vertical.above ? ` ${styles.popupAbove}` : ''}`}
          style={vertical.maxHeight === undefined ? undefined : { maxHeight: vertical.maxHeight }}
          role="dialog"
          aria-label={t('datepicker.popup')}
        >
          <div className={styles.header}>
            <button type="button" className={styles.navBtn}
              onClick={() => shiftMonth(-1)} disabled={!canGoPrev}
              aria-label={t('datepicker.prevMonth')}>‹</button>
            <div className={styles.monthLabel}>{monthLabel}</div>
            <button type="button" className={styles.navBtn}
              onClick={() => shiftMonth(1)} disabled={!canGoNext}
              aria-label={t('datepicker.nextMonth')}>›</button>
          </div>

          <MonthGrid
            year={viewYear}
            month={viewMonthIndex}
            weekStart={0}
            monoDays
            isSelected={day => toIso(new Date(day)) === value}
            isToday={day => toIso(new Date(day)) === todayIso}
            isDisabled={day => { const iso = toIso(new Date(day)); return (!!max && iso > max) || (!!min && iso < min); }}
            onPick={day => pick(toIso(new Date(day)))}
          />

          <div className={styles.footer}>
            <button type="button" className={styles.todayBtn}
              onClick={() => pick(todayIso)}
              disabled={!!(max && todayIso > max) || !!(min && todayIso < min)}>
              {t('datepicker.today')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function monthOfValue(value: string) { return value ? value.slice(0, 7) : isoToday().slice(0, 7); }
function monthStart(ym: string) { return ym + '-01'; }
function monthEnd(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  return `${y}-${pad2(m)}-${pad2(new Date(y, m, 0).getDate())}`;
}

function toIso(d: Date) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function isoToday() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function pad2(n: number) { return n < 10 ? `0${n}` : `${n}`; }

function formatDisplay(iso: string, dateFormat: DateFormat) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return formatDate(dt, dateFormat, { variant: 'year', system: { year: 'numeric', month: 'short', day: 'numeric' } });
}

function formatMonth(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
}
