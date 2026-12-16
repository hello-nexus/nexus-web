// Default-deny capture-phase interaction guard for Phase 1 view-only assist mode.
//
// Installed exclusively by src/assist/dashboard/entry.tsx on mount (synchronously
// before React mounts) and removed on teardown. Every listener is registered on
// `window` in the capture phase so it runs before any React handler, dnd-kit
// sensor, canvas listener, or global window capture listener.
//
// When view-only is active, blocks every mutating pointer, mouse, touch (except
// touchmove for scrolling), drag, input, form, IME composition, wheel-on-control,
// contextmenu, and keydown event unless the event target is inside an element
// explicitly marked with `data-assist-allow` (or is itself `data-assist-allow-self`).
// On allowed targets, keydown still allows only unmodified activation/navigation
// keys so global shortcuts (Cmd/Ctrl+K, /, Cmd/Ctrl+Z) never fire.
//
// Hover and tooltips (pointermove, pointerenter, pointerleave, mouseover,
// mouseout), touch scrolling (touchmove, plus non-prevented touchstart on
// non-control containers so native panning works), and container wheel
// scrolling remain functional. Blocked pointerdown/mousedown/touchstart events
// dispatch a synthetic `nexus:assist-outside-dismiss` event on `document` so
// open read-only menus and popovers can close without unblocking the
// underlying control.

export const ASSIST_ALLOW_ATTR = 'data-assist-allow';
export const ASSIST_ALLOW_SELF_ATTR = 'data-assist-allow-self';
export const ASSIST_ALLOW_DOWNLOAD_ATTR = 'data-assist-allow-download';
export const ASSIST_OUTSIDE_DISMISS_EVENT = 'nexus:assist-outside-dismiss';

const BLOCKED_INTERACTION_EVENTS: readonly string[] = [
  'pointerdown',
  'pointerup',
  'pointercancel',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'auxclick',
  'dragstart',
  'dragenter',
  'dragover',
  'drop',
  'touchstart',
  'touchend',
  'touchcancel',
  'beforeinput',
  'input',
  'change',
  'paste',
  'cut',
  'keyup',
  'keypress',
  'submit',
  'reset',
  'compositionstart',
  'compositionupdate',
  'compositionend',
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

const ALLOWED_TARGET_KEYS = new Set([
  'Enter',
  ' ',
  ...SCROLL_NAV_KEYS,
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

/** Allows only the ephemeral `<a download href="blob:...">` click that View-class
 *  export helpers (support bundle, diagnostics report) create programmatically. */
function isAllowedProgrammaticDownload(e: Event): boolean {
  if (e.type !== 'click') return false;
  const el = targetElement(e.target);
  if (!(el instanceof HTMLAnchorElement)) return false;
  return el.hasAttribute(ASSIST_ALLOW_DOWNLOAD_ATTR)
    && el.hasAttribute('download')
    && el.href.startsWith('blob:');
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
 * Installs the capture-phase default-deny interaction guard on `window` while
 * the assist dashboard is mounted. Returns a cleanup function.
 */
export function installAssistInteractionGuard(
  isViewOnly: () => boolean,
): () => void {
  const onBlockedInteraction = (e: Event) => {
    if (!isViewOnly()) return;
    if (isAllowedTarget(e.target) || isAllowedProgrammaticDownload(e)) return;
    if (e.type === 'mousedown' || e.type === 'pointerdown') {
      document.dispatchEvent(new CustomEvent(ASSIST_OUTSIDE_DISMISS_EVENT, { detail: { target: e.target } }));
    }
    if (e.type === 'touchstart' && !isControlElement(targetElement(e.target))) {
      document.dispatchEvent(new CustomEvent(ASSIST_OUTSIDE_DISMISS_EVENT, { detail: { target: e.target } }));
      e.stopImmediatePropagation();
      e.stopPropagation();
      return;
    }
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
  // unmodified activation/navigation on allowed targets, and scroll keys when
  // focus is not on a control. Global shortcuts (Cmd/Ctrl+K, /, Cmd/Ctrl+Z)
  // are always blocked even when focus sits on an allowed element.
  const onKeyDown = (e: Event) => {
    if (!isViewOnly()) return;
    const ke = e as KeyboardEvent;
    const hasModifier = ke.metaKey || ke.ctrlKey || ke.altKey;
    if (!hasModifier && (ke.key === 'Tab' || ke.key === 'Escape')) return;
    if (isAllowedTarget(ke.target)) {
      if (!hasModifier && ALLOWED_TARGET_KEYS.has(ke.key)) return;
      blockEvent(e);
      return;
    }
    if (!hasModifier && SCROLL_NAV_KEYS.has(ke.key)) {
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      if (!isControlElement(targetElement(ke.target)) && !isControlElement(activeEl)) {
        return;
      }
    }
    blockEvent(e);
  };

  for (const type of BLOCKED_INTERACTION_EVENTS) {
    window.addEventListener(type, onBlockedInteraction, type === 'touchstart' ? { capture: true, passive: false } : true);
  }
  window.addEventListener('contextmenu', onContextMenu, true);
  window.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener('keydown', onKeyDown, true);

  return () => {
    for (const type of BLOCKED_INTERACTION_EVENTS) {
      window.removeEventListener(type, onBlockedInteraction, true);
    }
    window.removeEventListener('contextmenu', onContextMenu, true);
    window.removeEventListener('wheel', onWheel, true);
    window.removeEventListener('keydown', onKeyDown, true);
  };
}
