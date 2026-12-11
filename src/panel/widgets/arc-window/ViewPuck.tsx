import { Eye } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from '../../../lib/i18n';
import { ARC_POV_MESSAGE } from './ArcWindowWidget';
import { POV_HEIGHT_LIMIT_IN, POV_OFFSET_LIMIT_IN } from './arcWindowConfig';
import { eyeToPuck, puckToEye } from './puckMath';
import styles from './ViewPuck.module.scss';

const NUDGE_IN = 0.25;

interface Props {
  /** The panel page's preview pane; the puck is placed over the canvas inside it. */
  pane: HTMLElement;
  widgetId: string;
  povX: number;
  povY: number;
  /** Saves the viewpoint; called when a drag ends or a key moves it. */
  onCommit: (povX: number, povY: number) => void;
}

/** The preview canvas inside the pane, as fractions of the pane the puck is positioned against. */
function canvasRect(pane: HTMLElement): { left: number; top: number; width: number; height: number } | null {
  const frame = pane.querySelector('iframe');
  if (!frame) return null;
  const f = frame.getBoundingClientRect();
  const p = pane.getBoundingClientRect();
  if (f.width <= 0 || f.height <= 0) return null;
  return { left: f.left - p.left, top: f.top - p.top, width: f.width, height: f.height };
}

/**
 * A small puck on the preview marking where the eye looks through the display. Dragging it moves the view live, in the
 * preview, and saves on release. It carries no text: its accessible name is its only label.
 */
export function ViewPuck({ pane, widgetId, povX, povY, onCommit }: Props) {
  const { t } = useTranslation();
  const [rect, setRect] = useState<ReturnType<typeof canvasRect>>(null);
  const [live, setLive] = useState<{ povX: number; povY: number } | null>(null);
  const dragging = useRef(false);

  // Follow the canvas as the pane resizes and as the curtain pushes it about.
  useEffect(() => {
    const measure = () => setRect(canvasRect(pane));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    const frame = pane.querySelector('iframe');
    if (frame) observer.observe(frame);
    window.addEventListener('resize', measure);
    // The curtain animates the preview's size; the frame's own box reports it.
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [pane]);

  const post = useCallback((x: number, y: number) => {
    pane.querySelector('iframe')?.contentWindow?.postMessage({ type: ARC_POV_MESSAGE, widgetId, povX: x, povY: y }, window.location.origin);
  }, [pane, widgetId]);

  const eyeAt = (clientX: number, clientY: number) => {
    const r = canvasRect(pane);
    const p = pane.getBoundingClientRect();
    if (!r) return null;
    return puckToEye({ x: (clientX - p.left - r.left) / r.width, y: (clientY - p.top - r.top) / r.height });
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    const eye = eyeAt(e.clientX, e.clientY);
    if (eye) { setLive(eye); post(eye.povX, eye.povY); }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!dragging.current) return;
    const eye = eyeAt(e.clientX, e.clientY);
    if (eye) { setLive(eye); post(eye.povX, eye.povY); }
  };
  const onPointerUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (live) onCommit(live.povX, live.povY);
    setLive(null);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [-NUDGE_IN, 0], ArrowRight: [NUDGE_IN, 0], ArrowUp: [0, NUDGE_IN], ArrowDown: [0, -NUDGE_IN] };
    const d = step[e.key];
    if (!d) return;
    e.preventDefault();
    const x = Math.max(-POV_OFFSET_LIMIT_IN, Math.min(POV_OFFSET_LIMIT_IN, povX + d[0]));
    const y = Math.max(-POV_HEIGHT_LIMIT_IN, Math.min(POV_HEIGHT_LIMIT_IN, povY + d[1]));
    post(x, y);
    onCommit(x, y);
  };

  if (!rect) return null;
  const at = eyeToPuck(live?.povX ?? povX, live?.povY ?? povY);
  return (
    <button
      type="button"
      className={styles.puck}
      data-dragging={live ? 'true' : undefined}
      style={{ left: rect.left + at.x * rect.width, top: rect.top + at.y * rect.height }}
      aria-label={t('arcWindow.puck')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    >
      <Eye size={13} aria-hidden />
    </button>
  );
}
