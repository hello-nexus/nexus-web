// Default-deny capture-phase interaction guard for Phase 1 view-only assist mode.
//
// Installed exclusively by src/assist/dashboard/entry.tsx on mount and removed
// on teardown. When view-only is active, blocks every mutating pointer, mouse,
// touch, drag, input, wheel-on-control, contextmenu, and keydown event in the
// capture phase BEFORE any React handler, dnd-kit sensor, canvas listener, or
// global shortcut listener (undo/redo, command palette) can run, unless the
// event target is inside an element explicitly marked with `data-assist-allow`.
//
// Hover and tooltips (pointermove, pointerenter, pointerleave, mouseover,
// mouseout) and scroll navigation (wheel on non-control containers, Tab,
// Shift+Tab, Escape, and arrow/Page/Home/End when focus is not on a control)
// remain functional.

export const ASSIST_ALLOW_ATTR = 'data-assist-allow';
export const ASSIST_ALLOW_SELF_ATTR = 'data-assist-allow-self';

const BLOCKED_INTERACTION_EVENTS: readonly string[] = [
  'pointerdown',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'dragstart',
  'drop',
  'touchstart',
  'beforeinput',
  'input',
  'change',
  'paste',
  'cut',
];

const CONTROL_SELECTOR =
  'input, textarea, select, button, [role="button"], [role="slider"], [role="spinbutton"], [role="switch"], [role="radio"], [role="checkbox"], [role="combobox"], [role="listbox"], [role="option"], [role="menuitem"], [role="menuitemradio"], [role="gridcell"], [role="treeitem"], [contenteditable="true"]';

const SCROLL_NAV_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);

function targetElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

function isAllowedTarget(target: EventTarget | null): boolean {
  const el = targetElement(target);
  if (!el) return false;
  if (el.hasAttribute(ASSIST_ALLOW_SELF_ATTR)) return true;
  return el.closest(`[${ASSIST_ALLOW_ATTR}]`) !== null;
}

function isControlElement(el: Element | null): boolean {
  if (!el) return false;
  return el.closest(CONTROL_SELECTOR) !== null;
}

function blockEvent(e: Event): void {
  e.preventDefault();
  e.stopImmediatePropagation();
  e.stopPropagation();
}

/**
 * Installs the capture-phase default-deny interaction guard on `document` and
 * `window` while the assist dashboard is mounted. Returns a cleanup function.
 */
export function installAssistInteractionGuard(
  isViewOnly: () => boolean,
): () => void {
  const onBlockedInteraction = (e: Event) => {
    if (!isViewOnly()) return;
    if (isAllowedTarget(e.target)) return;
    blockEvent(e);
  };

  // Right-click context menus are always blocked in view-only mode, even on
  // navigation/inspection elements marked with data-assist-allow.
  const onContextMenu = (e: Event) => {
    if (!isViewOnly()) return;
    blockEvent(e);
  };

  // Allow page/container scrolling, but block wheel adjustments on controls
  // (e.g. number inputs, sliders, selects) unless explicitly allowed.
  const onWheel = (e: Event) => {
    if (!isViewOnly()) return;
    if (isAllowedTarget(e.target)) return;
    if (isControlElement(targetElement(e.target))) {
      blockEvent(e);
    }
  };

  // Block all keydown events except focus navigation (Tab/Shift+Tab), Escape,
  // scroll keys when focus is not on a control, or keys inside an allowed site.
  const onKeyDown = (e: Event) => {
    if (!isViewOnly()) return;
    const ke = e as KeyboardEvent;
    if (ke.key === 'Tab' || ke.key === 'Escape') return;
    if (isAllowedTarget(ke.target)) return;
    if (SCROLL_NAV_KEYS.has(ke.key) && !ke.metaKey && !ke.ctrlKey && !ke.altKey) {
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      if (!isControlElement(targetElement(ke.target)) && !isControlElement(activeEl)) {
        return;
      }
    }
    blockEvent(e);
  };

  for (const type of BLOCKED_INTERACTION_EVENTS) {
    document.addEventListener(type, onBlockedInteraction, type === 'touchstart' ? { capture: true, passive: false } : true);
  }
  document.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener('keydown', onKeyDown, true);

  return () => {
    for (const type of BLOCKED_INTERACTION_EVENTS) {
      document.removeEventListener(type, onBlockedInteraction, true);
    }
    document.removeEventListener('contextmenu', onContextMenu, true);
    document.removeEventListener('wheel', onWheel, true);
    window.removeEventListener('keydown', onKeyDown, true);
  };
}
