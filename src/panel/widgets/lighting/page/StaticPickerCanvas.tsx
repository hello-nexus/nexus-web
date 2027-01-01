import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Pin } from 'lucide-react';
import { useTranslation } from '../../../../lib/i18n';
import { useEffectThumbnail } from '../../../../hooks/useEffectThumbnail';
import {
  PICKER_SEGMENT_COLS, PICKER_SEGMENT_ROWS, SEGMENT_SWATCHES,
  canTakePick, pickerHexAt, pickerPointFor, sameSwatch, segmentCellFor, segmentHexAt,
} from './staticPickerField';
import { effectiveZoom, pointerFraction, rectZoomShortfall } from '../../../../lib/zoomedPointer';
import styles from '../LightingPage.module.scss';
import { useCanEditFreeText } from '../../common/usePanelKeyboard';

export interface PickerDevice {
  id: string;
  name: string;
  /** The colour this device currently wears. */
  hex: string;
  /** Pinned: a press with nothing selected does not move it. */
  pinned?: boolean;
}

// The staticNoticeFade keyframes own the fade; this drives their duration.
const NOTICE_MS = 3800;
/** How long the copy button holds its check. */
const COPIED_MS = 1500;
/** Keeps a dot whole when its colour sits on the field's own edge. */
const DOT_EDGE = 15;
const LABEL_EDGE = 90;

interface Marker extends PickerDevice {
  /** Centre of the dot, or of the cell in segmented mode. */
  left: number;
  top: number;
  /** The colour is not the one this spot stands for, so the mark reads dashed. */
  inexact: boolean;
  align: 'start' | 'center' | 'end';
  /** The bottom row's label has no room below the cell. */
  labelAbove: boolean;
  /** Devices sharing this spot, beyond this one. */
  extra: number;
  /** Set in segmented mode: the cell to outline. */
  cell: { w: number; h: number } | null;
}

/**
 * Static mode's canvas. The colour field IS the picker: the selected devices
 * ride it on the colour they wear, and pressing anywhere moves every one of
 * them to the colour under the pointer. Segmented samples that same field on a
 * coarse grid, so a press snaps to a swatch and outlines it.
 *
 * A pattern effect (gradient, two-tone, spectrum) has its colours placed by the
 * effect rather than per device, so selecting one blasts its render across the
 * whole canvas, drops the marks, and answers a press with a notice instead.
 */
export function StaticPickerCanvas({
  devices, implied, hex, segmented, fill, patternEffect, patternSlot, patternVersion, gpuAvailable,
  onPreview, onCommit,
}: {
  /** Devices whose color gets a mark, in rail order. */
  devices: PickerDevice[];
  /** Nothing is selected, so the marks read dotted. */
  implied?: boolean;
  /** The colour the selection shares; '' when they disagree. */
  hex: string;
  /** Sample the field on the coarse grid instead of continuously. */
  segmented: boolean;
  /** Touch surfaces hand the field a whole preview cell, so it takes all of it. */
  fill?: boolean;
  /** Non-null when the selection wears a pattern - the field is replaced by it. */
  patternEffect: string | null;
  patternSlot: number;
  patternVersion: string;
  gpuAvailable: boolean;
  /** Fires per pointer-move; the caller paces its own writes. */
  onPreview: (hex: string) => void;
  onCommit: (hex: string) => void;
}) {
  const { t } = useTranslation();
  // The hex value is typed; with no keyboard it shows as text.
  const canType = useCanEditFreeText();
  const fieldRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [notice, setNotice] = useState<{ title: string; body: string; seq: number } | null>(null);
  const noticeSeq = useRef(0);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The pointer that owns the current pick; a second contact steers only by taking over from a quiet one.
  const activePointer = useRef<number | null>(null);
  // When the owner last touched down or dragged, so a late contact can tell a live stroke from a rest.
  const lastActiveAt = useRef(0);
  const lastHex = useRef<string | null>(null);
  // Held only while the input is focused, so a half-typed hex is not clobbered
  // by the value the last valid keystroke already committed.
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const blastUrl = useEffectThumbnail(
    patternEffect ?? '', patternSlot, patternVersion,
    !patternEffect || !gpuAvailable, true,
  );

  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
  }, []);

  const showNotice = useCallback((title: string, body: string) => {
    noticeSeq.current += 1;
    setNotice({ title, body, seq: noticeSeq.current });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);

  // One mark per spot: devices sharing a colour (or a cell) collapse into it and
  // the label's count is what says how many.
  const markers = useMemo<Marker[]>(() => {
    if (patternEffect || !size.w || !size.h) return [];
    const cw = size.w / PICKER_SEGMENT_COLS;
    const ch = size.h / PICKER_SEGMENT_ROWS;
    const out: Marker[] = [];
    const at = new Map<string, number>();
    for (const d of devices) {
      if (!d.hex) continue;
      const p = pickerPointFor(d.hex);
      const cell = segmented ? segmentCellFor(p.x, p.y) : null;
      const key = cell ? `${cell.col},${cell.row}` : d.hex.toLowerCase();
      const seen = at.get(key);
      if (seen !== undefined) {
        out[seen].extra += 1;
        out[seen].pinned = !!out[seen].pinned && !!d.pinned;
        continue;
      }
      at.set(key, out.length);
      const left = cell
        ? (cell.col + 0.5) * cw
        : Math.min(size.w - DOT_EDGE, Math.max(DOT_EDGE, p.x * size.w));
      const top = cell
        ? (cell.row + 0.5) * ch
        : Math.min(size.h - DOT_EDGE, Math.max(DOT_EDGE, p.y * size.h));
      const swatch = cell ? SEGMENT_SWATCHES[cell.row * PICKER_SEGMENT_COLS + cell.col] : '';
      out.push({
        ...d,
        left,
        top,
        inexact: cell ? !sameSwatch(d.hex.toLowerCase(), swatch.toLowerCase()) : p.offField,
        align: left < LABEL_EDGE ? 'start' : left > size.w - LABEL_EDGE ? 'end' : 'center',
        labelAbove: !!cell && cell.row === PICKER_SEGMENT_ROWS - 1,
        extra: 0,
        cell: cell ? { w: cw, h: ch } : null,
      });
    }
    return out;
  }, [devices, patternEffect, segmented, size.h, size.w]);

  // Fixed for a gesture: zoom and layout do not change while a finger is down.
  const shortfall = useRef(1);

  const hexAtEvent = useCallback((clientX: number, clientY: number, measure = false) => {
    const el = fieldRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    if (measure) shortfall.current = rectZoomShortfall(r.width, el.offsetWidth, effectiveZoom(el));
    // The field sits under the immersive body's zoom, where older engines
    // report the rect in unzoomed px while the pointer stays in viewport px.
    const { x: fx, y: fy } = pointerFraction(
      clientX, clientY, r, shortfall.current,
    );
    return segmented ? segmentHexAt(fx, fy) : pickerHexAt(fx, fy);
  }, [segmented]);

  const blocked = () => {
    if (patternEffect) {
      showNotice(t('lighting.static.patternNoticeTitle'), t('lighting.static.patternNoticeBody'));
      return true;
    }
    return false;
  };

  const handleDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // A new contact takes over from one that has gone quiet (a palm resting
    // before the fingertip lands, or a missed release), never from a fresh
    // tap or a drag in progress.
    if (
      activePointer.current !== null && e.pointerId !== activePointer.current
      && !canTakePick(performance.now() - lastActiveAt.current)
    ) return;
    if (blocked()) return;
    const picked = hexAtEvent(e.clientX, e.clientY, true);
    if (!picked) return;
    activePointer.current = e.pointerId;
    lastActiveAt.current = performance.now();
    lastHex.current = picked;
    e.currentTarget.setPointerCapture(e.pointerId);
    onPreview(picked);
  };

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== activePointer.current) return;
    const picked = hexAtEvent(e.clientX, e.clientY);
    if (!picked || picked === lastHex.current) return;
    lastHex.current = picked;
    lastActiveAt.current = performance.now();
    onPreview(picked);
  };

  const handleUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== activePointer.current) return;
    activePointer.current = null;
    if (lastHex.current) onCommit(lastHex.current);
  };

  const handleHexChange = (raw: string) => {
    setHexDraft(raw);
    const trimmed = raw.trim();
    const normalized = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    if (/^#[0-9a-f]{6}$/i.test(normalized)) onCommit(normalized.toLowerCase());
  };

  const handleCopy = async () => {
    if (!hex) return;
    try {
      await navigator.clipboard.writeText(hex.toUpperCase());
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), COPIED_MS);
    } catch { /* older panel WebViews have no async clipboard; no toast to show */ }
  };

  return (
    // The hold is one value: the CSS animation reads it from the constant.
    <div className={`${styles.staticPicker} ${fill ? styles.staticPickerFill : ''}`} style={{ '--picker-notice-hold': `${NOTICE_MS}ms` } as React.CSSProperties}>
      <div
        ref={fieldRef}
        data-pick
        className={`${styles.staticField} ${fill ? styles.staticFieldFill : ''} ${patternEffect ? styles.staticFieldPattern : ''} ${!patternEffect && segmented ? styles.staticFieldSegmented : ''}`}
        style={patternEffect && blastUrl ? { backgroundImage: `url(${blastUrl})` } : undefined}
        // The field owns its drag; without this a vertical pick on a panel
        // sheet arms the swipe-to-dismiss instead of moving the colour.
        data-panel-no-sheet-swipe="true"
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onLostPointerCapture={handleUp}
      >
        {!patternEffect && segmented && (
          <div
            className={styles.staticSegments}
            style={{
              gridTemplateColumns: `repeat(${PICKER_SEGMENT_COLS}, 1fr)`,
              gridTemplateRows: `repeat(${PICKER_SEGMENT_ROWS}, 1fr)`,
            }}
            aria-hidden
          >
            {SEGMENT_SWATCHES.map((swatch, i) => (
              <span key={i} style={{ backgroundColor: swatch }} />
            ))}
          </div>
        )}
        {markers.map(m => (
          <div key={m.id} className={styles.staticPin} style={{ left: `${m.left}px`, top: `${m.top}px` }}>
            {m.cell ? (
              <span
                className={`${styles.staticCell} ${m.inexact ? styles.staticCellInexact : ''} ${implied ? styles.staticCellImplied : ''}`}
                style={{ width: `${m.cell.w}px`, height: `${m.cell.h}px` }}
              />
            ) : (
              <span
                className={`${styles.staticPinDot} ${m.inexact ? styles.staticPinDotOff : ''} ${implied ? styles.staticPinDotImplied : ''}`}
                style={{ backgroundColor: m.hex }}
              />
            )}
            <span
              className={[
                styles.staticPinLabel,
                m.align === 'start' ? styles.staticPinLabelStart : '',
                m.align === 'end' ? styles.staticPinLabelEnd : '',
                m.labelAbove ? styles.staticPinLabelAbove : '',
              ].join(' ')}
            >
              {m.pinned && <Pin className={styles.staticPinLabelPin} aria-hidden />}
              <span className={styles.staticPinName}>{m.name}</span>
              {m.extra > 0 && <span className={styles.staticPinCount}>{`+${m.extra}`}</span>}
            </span>
          </div>
        ))}
        {!patternEffect && (
          // Its own pointer target: a press here aims at the input, not the field.
          <div className={styles.staticHex} onPointerDown={e => e.stopPropagation()}>
            <span className={styles.staticHexSwatch} style={hex ? { backgroundColor: hex } : undefined} />
            {canType ? (
              <input
                type="text"
                className={styles.staticHexInput}
                value={hexDraft ?? (hex ? hex.toUpperCase() : '')}
                onChange={e => handleHexChange(e.target.value)}
                onFocus={() => setHexDraft(hex ? hex.toUpperCase() : '')}
                onBlur={() => setHexDraft(null)}
                spellCheck={false}
                maxLength={7}
                aria-label={t('common.hexColor')}
              />
            ) : <span className={styles.staticHexInput}>{hex ? hex.toUpperCase() : ''}</span>}
            <button
              type="button"
              className={styles.staticHexCopy}
              onClick={() => { void handleCopy(); }}
              disabled={!hex}
              aria-label={t('lighting.static.copyColor')}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            </button>
          </div>
        )}
        {notice && (
          <div className={styles.staticNotice}>
            <div key={notice.seq} className={styles.staticNoticeBox}>
              <strong>{notice.title}</strong>
              <span>{notice.body}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
