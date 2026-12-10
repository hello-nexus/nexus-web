import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import classNames from 'classnames';
import { registerPortaledPopover, unregisterPortaledPopover } from '../Overlay/modalStack';
import { usePortalRoot } from '../ThemeScope/ThemeScope';
import { fitToBounds, popupBounds } from '../TileBounds/tileBoundsGeometry';
import styles from './Popover.module.scss';

export type PopoverPlacement =
  | 'bottom-start'
  | 'bottom-end'
  | 'right-start'
  | 'right-end'
  | 'top-start'
  | 'top-end'
  | 'left-start';

export interface PopoverProps {
  open: boolean;
  /** Called for an outside press, a scroll of an ancestor, or Escape; `event` is the one that asked, so a caller can tell where a press landed. */
  /** Return false to decline the close (the popover stays open); anything else counts as closed. */
  onClose: (event?: Event) => void | boolean;
  children: ReactNode;
  /**
   * The element the popover is anchored to. Used for click-outside detection
   * (clicks inside the anchor don't dismiss). The anchor is normally the
   * trigger's wrapping element so the trigger button itself is "inside".
   */
  anchorRef: RefObject<HTMLElement | null>;
  placement?: PopoverPlacement;
  className?: string;
  /** Aria role; defaults to 'dialog'. */
  role?: 'dialog' | 'menu' | 'listbox';
  /** Accessible label for the popover container. */
  ariaLabel?: string;
  /** Render in document.body at fixed coordinates, so a scrolling or clipping
   *  ancestor cannot cut it off. Flips to the other side when it would leave
   *  the viewport. */
  portal?: boolean;
  /** With portal: keep the popover inside this element's box instead of the viewport. */
  boundsRef?: RefObject<HTMLElement | null>;
  /** With portal and boundsRef: shrink the card to the bounds and scroll its content instead of letting it spill out. */
  shrinkToBounds?: boolean;
  /** Move focus into the card when it opens, and back to the trigger when it closes (unless focus moved elsewhere meanwhile). */
  manageFocus?: boolean;
  /** With portal and a top or bottom placement: the distance, px, between the anchor and the popover on whichever side it opens. Defaults to the standard gap. */
  gap?: number;
  /** Called once per open, when the popover can take focus: at once inline, or after a portaled one has measured its position. */
  onPositioned?: () => void;
}

// Matches the inline placement offsets in Popover.module.scss.
const GAP = 6;
const SIDE_GAP = 8;
const VIEWPORT_MARGIN = 8;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

// Surfaces that float above the page (a select menu, a portaled popover); a scroll inside one is not the page moving.
const FLOATING_SURFACE = '[data-select-menu], [data-portaled-popover]';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Open popovers. Escape skips a popover whose card holds another open popover's trigger, so one opened from
// inside another closes first and does not take its parent down with it. Containment, not open order, because a
// parent and child can mount in one commit.
interface OpenEntry { card: () => HTMLElement | null; anchor: () => HTMLElement | null }
const openPopovers = new Set<OpenEntry>();

/**
 * Inline-anchored popover. Renders nothing when `open` is false. When open,
 * renders a positioned card relative to the closest positioned ancestor
 * (typically the consumer's wrapper around the trigger). Handles click-outside
 * dismissal via `anchorRef` and Escape-key dismissal.
 *
 * Consumers control trigger styling and place the popover next to the trigger:
 *
 *   const wrapRef = useRef<HTMLDivElement>(null);
 *   const [open, setOpen] = useState(false);
 *   <div ref={wrapRef} style={{ position: 'relative' }}>
 *     <button onClick={() => setOpen(o => !o)}>Trigger</button>
 *     <Popover open={open} onClose={() => setOpen(false)} anchorRef={wrapRef}>
 *       Content
 *     </Popover>
 *   </div>
 */
export function Popover({
  open,
  onClose,
  children,
  anchorRef,
  placement = 'bottom-start',
  className,
  role = 'dialog',
  ariaLabel,
  portal = false,
  boundsRef,
  shrinkToBounds = false,
  manageFocus = false,
  gap = GAP,
  onPositioned,
}: PopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  // Set by a press that React routes through this popover's tree, which includes a popover portaled out of it
  // (a picker opened from inside this one). The DOM contains() test cannot see such a press, so the flag does.
  const pressedWithinRef = useRef(false);
  const portalRoot = usePortalRoot();
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const reposition = useCallback(() => {
    const anchor = anchorRef.current;
    const pop = popoverRef.current;
    if (!anchor || !pop) return;
    const r = anchor.getBoundingClientRect();
    const [side, align] = placement.split('-');
    if (shrinkToBounds && boundsRef?.current) fitToBounds(pop, popupBounds(boundsRef.current), VIEWPORT_MARGIN, true);
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const b = boundsRef?.current?.getBoundingClientRect();
    const minY = Math.max(VIEWPORT_MARGIN, b ? b.top + VIEWPORT_MARGIN : 0);
    const bottomLimit = Math.min(window.innerHeight, b ? b.bottom : Infinity) - VIEWPORT_MARGIN;
    let top: number;
    let left: number;
    if (side === 'top' || side === 'bottom') {
      const below = r.bottom + gap;
      const above = r.top - gap - h;
      const fitsBelow = below + h <= bottomLimit;
      const fitsAbove = above >= minY;
      top = side === 'bottom' ? (fitsBelow || !fitsAbove ? below : above) : (fitsAbove || !fitsBelow ? above : below);
      left = align === 'start' ? r.left : r.right - w;
    } else {
      left = side === 'right' ? r.right + SIDE_GAP : r.left - SIDE_GAP - w;
      top = align === 'start' ? r.top : r.bottom - h;
    }
    const minX = Math.max(VIEWPORT_MARGIN, b ? b.left + VIEWPORT_MARGIN : 0);
    const maxX = Math.min(window.innerWidth, b ? b.right : Infinity) - w - VIEWPORT_MARGIN;
    const maxY = bottomLimit - h;
    setCoords({ top: clamp(top, minY, maxY), left: clamp(left, minX, maxX) });
  }, [anchorRef, boundsRef, placement, gap, shrinkToBounds]);

  useLayoutEffect(() => {
    if (open && portal) reposition();
  }, [open, portal, reposition]);

  const onPositionedRef = useRef(onPositioned);
  useEffect(() => { onPositionedRef.current = onPositioned; }, [onPositioned]);
  const positionedRef = useRef(false);
  useEffect(() => {
    if (!open) { positionedRef.current = false; return; }
    if (positionedRef.current || (portal && !coords)) return;
    positionedRef.current = true;
    onPositionedRef.current?.();
  }, [open, portal, coords]);

  useEffect(() => {
    if (!open || !portal) return;
    // Mounted open, the anchor's ref attaches after this popover's layout effect.
    reposition();
    // A scrolling ancestor carries the anchor away; fixed coordinates cannot follow it.
    // A floating menu or popover opened from inside this one is portaled out of it, so DOM containment cannot see it;
    // a scroll in such a surface never carries the anchor away.
    const onScroll = (e: Event) => {
      const target = e.target as Element | null;
      if (popoverRef.current?.contains(target as Node) || target?.closest?.(FLOATING_SURFACE)) return;
      onClose(e);
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, portal, reposition, onClose]);

  useEffect(() => {
    if (!open) return;
    pressedWithinRef.current = false;
    const onMouseDown = (e: MouseEvent) => {
      if (pressedWithinRef.current) {
        pressedWithinRef.current = false;
        return;
      }
      const target = e.target as Node;
      const inAnchor = anchorRef.current?.contains(target) ?? false;
      const inPopover = popoverRef.current?.contains(target) ?? false;
      if (!inAnchor && !inPopover) onClose(e);
    };
    // Capture phase: a close marks Escape defaultPrevented so the modal stack skips it. The
    // event is not stopped, so listeners after this one (a select menu) still see it.
    const me: OpenEntry = { card: () => popoverRef.current, anchor: () => anchorRef.current };
    openPopovers.add(me);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const card = popoverRef.current;
      for (const other of openPopovers) {
        const a = other.anchor();
        if (other !== me && a && card?.contains(a)) return;
      }
      if (onClose(e) !== false) e.preventDefault();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKey, true);
      openPopovers.delete(me);
    };
  }, [open, onClose, anchorRef]);

  // The card hides until it is placed, so focus waits for coordinates.
  const placed = !portal || coords !== null;
  useEffect(() => {
    if (!open || !manageFocus || !placed) return;
    const pop = popoverRef.current;
    if (!pop) return;
    if (!pop.hasAttribute('tabindex')) pop.tabIndex = -1;
    (pop.querySelector<HTMLElement>(FOCUSABLE) ?? pop).focus({ preventScroll: true });
  }, [open, manageFocus, placed]);

  // On close, focus returns to the trigger only when nothing else took it (an outside press moves it on its own).
  useEffect(() => {
    if (!open || !manageFocus) return;
    const anchor = anchorRef.current;
    return () => {
      const active = document.activeElement;
      if (!active || active === document.body) anchor?.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    };
  }, [open, manageFocus, anchorRef]);

  // Lets a modal's Tab trap reach this popover when it is anchored inside the modal.
  useEffect(() => {
    const el = popoverRef.current;
    const anchor = anchorRef.current;
    if (!open || !portal || !el || !anchor) return;
    registerPortaledPopover(el, anchor);
    return () => unregisterPortaledPopover(el);
  }, [open, portal, anchorRef]);

  if (!open) return null;

  const node = (
    <div
      ref={popoverRef}
      role={role}
      aria-label={ariaLabel}
      className={classNames(styles.popover, portal ? styles.portaled : styles[`placement_${placement.replace('-', '_')}`], className)}
      style={portal ? { top: coords?.top ?? 0, left: coords?.left ?? 0, visibility: coords ? undefined : 'hidden' } : undefined}
      onMouseDown={() => { pressedWithinRef.current = true; }}
      data-portaled-popover={portal || undefined}
      data-skin-part="surface"
    >
      {children}
    </div>
  );
  return portal ? createPortal(node, portalRoot) : node;
}
