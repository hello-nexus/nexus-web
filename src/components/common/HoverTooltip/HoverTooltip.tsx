import { cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { tooltipOpenDelay, notifyTooltipOpen, notifyTooltipClose } from '../tooltipDelay';
import { isRestoringModalFocus, onModalOpen } from '../Overlay/modalStack';
import { useSkinPortalHost } from '../ThemeScope/PanelSkinScope';
import { clampToViewport, VIEWPORT_MARGIN } from './placement';
import styles from './HoverTooltip.module.scss';

interface HoverTooltipProps {
  /** Bold first line of the tooltip body. Optional - omit for a single-line tooltip. */
  title?: string;
  /** Description shown below the title (or as the only line if title is
   *  omitted). Usually a string; accepts any ReactNode for a multi-line body
   *  (e.g. one line per list item, separated with <br />). */
  body: ReactNode;
  /** Preferred side. Default 'bottom'. */
  side?: 'top' | 'bottom' | 'right' | 'left';
  /** Shows the tooltip while true, through presses and modals: a confirmation the caller times out, such as Copied. */
  show?: boolean;
  /** Trigger content. MUST be a single React element (button, div, span, etc.).
   *  The element's own pointer / focus handlers are preserved - we chain ours
   *  onto them via cloneElement so consumers can keep custom behavior. */
  children: ReactNode;
}

const OFFSET = 8;

// The pointer-rest delay before opening lives in ../tooltipDelay as a shared
// "scan mode" coordinator: a lone hover pays the full delay, but scanning
// across a cluster of tooltips opens each one instantly. See tooltipOpenDelay.

type TriggerProps = {
  ref?: (el: Element | null) => void;
  onPointerEnter?: (e: React.PointerEvent) => void;
  onPointerLeave?: (e: React.PointerEvent) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
  onPointerCancel?: (e: React.PointerEvent) => void;
  onClick?: (e: React.MouseEvent) => void;
  onFocus?: (e: React.FocusEvent) => void;
  onBlur?: (e: React.FocusEvent) => void;
  'aria-describedby'?: string;
};

/**
 * Instant hover tooltip with an optional bold title line and a body line.
 * Opens on pointer enter, closes on leave / blur, renders into a portal on
 * document.body so any ancestor with `overflow: auto` / `clip` can't crop it.
 *
 * IMPORTANT: HoverTooltip does NOT wrap the trigger in an extra DOM element.
 * Handlers, ref, and aria-describedby are cloned directly onto the single
 * child element so flex / grid layouts and direct-child CSS selectors keep
 * working. Pass exactly one React element as `children` - an HTML element or
 * an SVG element (e.g. a chart's own `<text>` label) both work, since the
 * trigger ref only ever needs Element's own getBoundingClientRect.
 *
 * Companion to `InfoTooltip` (which carries its own (i) icon trigger and is
 * suited to section headings). Use `HoverTooltip` when the trigger is the
 * surrounding content itself, e.g. a chip button or icon-only control.
 */
export function HoverTooltip({ title, body, side = 'bottom', show = false, children }: HoverTooltipProps) {
  const skinHost = useSkinPortalHost();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<Element | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  // Whether THIS tooltip actually became visible. The shared scan-mode
  // coordinator must only see a close for a tooltip that really opened -
  // an incidental pass-through that's cancelled before the delay elapses
  // must not re-arm the scan window, or it would never lapse back.
  const openedRef = useRef(false);
  // Focus produced by a pointer press (mousedown / tap focuses the trigger)
  // must not open the tooltip: hover covers mouse, and on a touch surface
  // nothing ever closes it. The press arms this; the focus it causes consumes
  // it. click / pointercancel / blur clear it so a press that never focuses
  // (scroll-away tap, macOS click) cannot suppress a later keyboard focus.
  // On touch, focus arrives via the compat mouse events after pointerup, so
  // pointerup must NOT clear the flag.
  const pointerFocusRef = useRef(false);
  const tooltipId = useId();
  // An empty body (undefined / null / false / '') means "no tooltip right now":
  // the trigger renders untouched, so callers can pass a conditional body
  // without swapping the wrapper in and out of the tree.
  const hasBody = body !== undefined && body !== null && body !== false && body !== '';
  const visible = open || show;
  // A press clears coords even while `show` holds the tooltip open, so it re-measures then.
  const remeasure = show && coords === null;

  const cancelPendingOpen = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  };
  const scheduleOpen = () => {
    cancelPendingOpen();
    openTimerRef.current = window.setTimeout(() => {
      setOpen(true);
      openedRef.current = true;
      notifyTooltipOpen();
      openTimerRef.current = null;
    }, tooltipOpenDelay());
  };
  const close = () => {
    cancelPendingOpen();
    setOpen(false);
    // Clear so the next open re-measures from scratch (renders hidden until the
    // layout effect positions it) - never a stale-position flash.
    setCoords(null);
    if (openedRef.current) { openedRef.current = false; notifyTooltipClose(); }
  };

  // A modal opening takes over the screen; nothing under it keeps a tooltip.
  // close reads refs / stable setters only.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onModalOpen(() => close()), []);

  // On unmount, release scan mode if this tooltip was still open - otherwise
  // `scanning` stays latched in the shared coordinator with no timer to lapse
  // it, and the next casual hover would open instantly instead of delaying.
  useEffect(() => () => {
    cancelPendingOpen();
    if (openedRef.current) { openedRef.current = false; notifyTooltipClose(); }
  }, []);

  // The body going empty while open must also release the open state and the
  // scan window, since the trigger handlers are no longer attached.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!hasBody) close(); }, [hasBody]);

  const reposition = () => {
    const el = triggerRef.current;
    const tip = tooltipRef.current;
    if (!el || !tip) return;
    const r = el.getBoundingClientRect();
    // Measure the rendered tooltip so we can place its top-left corner exactly
    // (no CSS transform) and then clamp the whole box inside the viewport.
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let top: number;
    let left: number;
    if (side === 'bottom') { top = r.bottom + OFFSET; left = r.left + r.width / 2 - tw / 2; }
    else if (side === 'top') { top = r.top - OFFSET - th; left = r.left + r.width / 2 - tw / 2; }
    else if (side === 'right') { top = r.top + r.height / 2 - th / 2; left = r.right + OFFSET; }
    else { top = r.top + r.height / 2 - th / 2; left = r.left - OFFSET - tw; }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const m = VIEWPORT_MARGIN;
    // Flip only when the preferred side overflows and the opposite side has more room.
    const above = r.top - OFFSET - m;
    const below = vh - m - (r.bottom + OFFSET);
    const before = r.left - OFFSET - m;
    const after = vw - m - (r.right + OFFSET);
    if (side === 'bottom' && th > below && above > below) top = r.top - OFFSET - th;
    else if (side === 'top' && th > above && below > above) top = r.bottom + OFFSET;
    else if (side === 'right' && tw > after && before > after) left = r.left - OFFSET - tw;
    else if (side === 'left' && tw > before && after > before) left = r.right + OFFSET;
    setCoords(clampToViewport(left, top, tw, th, vw, vh));
  };

  // reposition is intentionally not a dep: it reads refs / closes over `side`
  // which IS in the dep list, and re-creating it each render would just
  // re-fire the effect needlessly.
  useLayoutEffect(() => {
    if (visible) reposition();
    else setCoords(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, side, remeasure]);
  useEffect(() => {
    if (!visible) return;
    const handler = () => reposition();
    window.addEventListener('scroll', handler, true);
    window.addEventListener('resize', handler);
    return () => {
      window.removeEventListener('scroll', handler, true);
      window.removeEventListener('resize', handler);
    };
    // reposition reads refs only; stable for the open lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Any press dismisses, the trigger's own included: a click is a commit, and
  // the thing it commits to (a menu, a modal, a state change) is the feedback
  // from that point on - a tooltip left hanging over the menu it just opened
  // is the same stale-hover artifact the CSS guard clears. Nothing re-opens it
  // until the pointer leaves and comes back. This also covers Chromium firing
  // no blur for an element that disables itself on click, which would
  // otherwise latch a focus-opened tooltip open.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = () => close();
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
    // close reads refs / stable setters only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!hasBody || !isValidElement(children)) {
    // Not a single element (fragment/string), or nothing to say: render as-is.
    return <>{children}</>;
  }

  const child = children as ReactElement<TriggerProps>;
  const childProps = child.props;

  // Chain our handlers behind the child's existing handlers so custom click /
  // focus logic on the wrapped element still fires. Event type intentionally
  // `any` - the helper is variant over pointer/focus event types and the
  // caller side passes the correctly-typed listener; a discriminated generic
  // would require duplicating each handler kind.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const chain = <T extends (e: any) => void>(theirs: T | undefined, ours: T): T =>
    ((e: any) => { theirs?.(e); ours(e); }) as T;
  /* eslint-enable @typescript-eslint/no-explicit-any */

  // Forward our ref AND any ref the caller already had on the child. React 19
  // keeps refs as a regular `ref` prop; older versions tucked it onto the
  // element as `.ref`. Check both so we work with whichever pattern the
  // caller used.
  const callerRef = (childProps as { ref?: unknown }).ref
    ?? (child as unknown as { ref?: unknown }).ref;
  const setRef = (el: Element | null) => {
    triggerRef.current = el;
    if (typeof callerRef === 'function') (callerRef as (el: Element | null) => void)(el);
    else if (callerRef && typeof callerRef === 'object') (callerRef as { current: Element | null }).current = el;
  };

  const trigger = cloneElement(child, {
    ref: setRef,
    onPointerEnter: chain(childProps.onPointerEnter, (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') scheduleOpen();
    }),
    onPointerLeave: chain(childProps.onPointerLeave, (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') close();
    }),
    // close() as well as the window listener above: a press landing before the
    // open delay elapses has no listener attached yet, and would otherwise pop
    // the tooltip open a moment after the click.
    onPointerDown: chain(childProps.onPointerDown, () => {
      pointerFocusRef.current = true;
      close();
    }),
    onPointerCancel: chain(childProps.onPointerCancel, () => { pointerFocusRef.current = false; }),
    onClick: chain(childProps.onClick, () => { pointerFocusRef.current = false; }),
    // Keyboard focus opens immediately (no delay) - tabbing to the element is
    // a deliberate commit. Pointer-press focus is swallowed via pointerFocusRef.
    onFocus: chain(childProps.onFocus, () => {
      if (pointerFocusRef.current) { pointerFocusRef.current = false; return; }
      // Focus a closing modal hands back is not the user arriving here.
      if (isRestoringModalFocus()) return;
      cancelPendingOpen(); setOpen(true); openedRef.current = true; notifyTooltipOpen();
    }),
    onBlur: chain(childProps.onBlur, () => { pointerFocusRef.current = false; close(); }),
    'aria-describedby': visible ? tooltipId : childProps['aria-describedby'],
  });

  return (
    <>
      {trigger}
      {visible && createPortal(
        // Rendered as soon as it opens (hidden until the layout effect measures
        // + clamps it) so getBoundingClientRect has a real box to size against.
        <span ref={tooltipRef} role="tooltip" id={tooltipId} className={styles.tooltip} data-skin-part="surface"
          style={{
            top: coords?.top ?? 0,
            left: coords?.left ?? 0,
            visibility: coords ? 'visible' : 'hidden',
          }}>
          {title && <span className={styles.title}>{title}</span>}
          <span className={styles.body}>{body}</span>
        </span>,
        skinHost ?? document.body,
      )}
    </>
  );
}
