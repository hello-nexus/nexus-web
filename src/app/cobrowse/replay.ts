// Replays the rep's pointer and keyboard input inside this page. The rep only sends
// events; this page decides what they may touch, so input aimed at a
// [data-assist-no-rep] control is dropped here and never reaches a handler.

import type { CbInput } from '../../assist/shared/cobrowseCodec';
import { markRepInput } from './attribution';
import { isInRepBlockedRegion, isRepBlockedElement, NO_REP_SELECTOR } from '../../lib/repAccess';
import { escapeTopModal } from '../../components/common/Overlay/modalStack';

export { NO_REP_SELECTOR };

/** The pointer id replayed events carry; real pointers never use it. */
export const REP_POINTER_ID = 1_000_003;

const FOCUSABLE = 'input,textarea,select,button,[tabindex],a[href],[contenteditable="true"],summary';
const MOD_ALT = 1;
const MOD_CTRL = 2;
const MOD_META = 4;
const MOD_SHIFT = 8;

export interface Replayer {
  handle(input: CbInput): void;
  destroy(): void;
}

export function isRepBlocked(el: Element | null): boolean {
  return isRepBlockedElement(el);
}

function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return true;
  if (!(el instanceof HTMLInputElement)) return false;
  return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color', 'image', 'hidden'].includes(el.type);
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype
    : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value); else el.value = value;
}

function fireInput(el: Element): void {
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function fireChange(el: Element): void {
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function selectionOf(el: HTMLInputElement | HTMLTextAreaElement): [number, number] {
  try {
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start !== null && end !== null) return [start, end];
  } catch {
    // Types without a selection range (number, email) edit at the end.
  }
  return [el.value.length, el.value.length];
}

function writeField(el: HTMLInputElement | HTMLTextAreaElement, value: string, caret: number): void {
  setNativeValue(el, value);
  try {
    el.setSelectionRange(caret, caret);
  } catch {
    // Not every input type has a caret.
  }
  fireInput(el);
}

function insertText(el: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  if (el.readOnly || el.disabled) return;
  const [start, end] = selectionOf(el);
  const next = el.value.slice(0, start) + text + el.value.slice(end);
  const max = el.maxLength;
  if (max >= 0 && next.length > max) return;
  writeField(el, next, start + text.length);
}

function editKey(el: HTMLInputElement | HTMLTextAreaElement, key: string): void {
  if (el.readOnly || el.disabled) return;
  const [start, end] = selectionOf(el);
  switch (key) {
    case 'Backspace':
      if (start !== end) writeField(el, el.value.slice(0, start) + el.value.slice(end), start);
      else if (start > 0) writeField(el, el.value.slice(0, start - 1) + el.value.slice(end), start - 1);
      break;
    case 'Delete':
      if (start !== end) writeField(el, el.value.slice(0, start) + el.value.slice(end), start);
      else if (end < el.value.length) writeField(el, el.value.slice(0, start) + el.value.slice(end + 1), start);
      break;
    case 'ArrowLeft': try { el.setSelectionRange(Math.max(0, start - 1), Math.max(0, start - 1)); } catch { /* no caret */ } break;
    case 'ArrowRight': try { el.setSelectionRange(Math.min(el.value.length, end + 1), Math.min(el.value.length, end + 1)); } catch { /* no caret */ } break;
    case 'Home': try { el.setSelectionRange(0, 0); } catch { /* no caret */ } break;
    case 'End': try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* no caret */ } break;
    case 'Enter':
      if (el instanceof HTMLTextAreaElement) insertText(el, '\n');
      else if (el.form) { try { el.form.requestSubmit(); } catch { /* no submit button */ } }
      break;
  }
}

function stepSelect(el: HTMLSelectElement, key: string): void {
  const delta = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 0;
  if (delta === 0 || el.disabled) return;
  const next = Math.min(el.options.length - 1, Math.max(0, el.selectedIndex + delta));
  if (next === el.selectedIndex) return;
  el.selectedIndex = next;
  fireInput(el);
  fireChange(el);
}

function selectByText(el: HTMLSelectElement, text: string): void {
  if (el.disabled) return;
  const needle = text.toLowerCase();
  const start = el.selectedIndex + 1;
  const order = [...Array.from(el.options).slice(start), ...Array.from(el.options).slice(0, start)];
  const hit = order.find((o) => !o.disabled && o.text.toLowerCase().startsWith(needle));
  if (!hit || hit.index === el.selectedIndex) return;
  el.selectedIndex = hit.index;
  fireInput(el);
  fireChange(el);
}

function setRangeFromX(el: HTMLInputElement, x: number): void {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0) return;
  const min = el.min === '' ? 0 : Number(el.min);
  const max = el.max === '' ? 100 : Number(el.max);
  const step = el.step === '' || el.step === 'any' ? 1 : Number(el.step) || 1;
  const ratio = Math.min(1, Math.max(0, (x - rect.left) / rect.width));
  const snapped = Math.round((min + ratio * (max - min) - min) / step) * step + min;
  const value = String(Math.min(max, Math.max(min, Number(snapped.toFixed(6)))));
  if (el.value === value) return;
  setNativeValue(el, value);
  fireInput(el);
}

function focusables(): HTMLElement[] {
  const all = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE));
  return all.filter((el) => {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false;
    if (el.closest('[hidden],[inert]') || isRepBlocked(el)) return false;
    return el.getClientRects().length > 0;
  });
}

function moveFocus(from: Element | null, backwards: boolean): void {
  const list = focusables();
  if (list.length === 0) return;
  const at = from instanceof HTMLElement ? list.indexOf(from) : -1;
  const next = backwards ? (at <= 0 ? list.length - 1 : at - 1) : (at + 1) % list.length;
  list[next]?.focus();
}

function scrollableAncestor(el: Element | null, dx: number, dy: number): Element | null {
  for (let node = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (dy !== 0 && /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node;
    if (dx !== 0 && /(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth) return node;
  }
  return document.scrollingElement;
}

function modifiers(mods: number | undefined) {
  const m = mods ?? 0;
  return { altKey: (m & MOD_ALT) !== 0, ctrlKey: (m & MOD_CTRL) !== 0, metaKey: (m & MOD_META) !== 0, shiftKey: (m & MOD_SHIFT) !== 0 };
}

/** Setting pointer capture for the replayed pointer must not fail, and routes its later events. */
function patchPointerCapture(onCapture: (el: Element | null) => void, isCaptured: (el: Element) => boolean): () => void {
  const proto = Element.prototype;
  const { setPointerCapture, releasePointerCapture, hasPointerCapture } = proto;
  proto.setPointerCapture = function patched(this: Element, id: number) {
    if (id === REP_POINTER_ID) { onCapture(this); return; }
    setPointerCapture.call(this, id);
  };
  proto.releasePointerCapture = function patched(this: Element, id: number) {
    if (id === REP_POINTER_ID) { if (isCaptured(this)) onCapture(null); return; }
    releasePointerCapture.call(this, id);
  };
  proto.hasPointerCapture = function patched(this: Element, id: number) {
    return id === REP_POINTER_ID ? isCaptured(this) : hasPointerCapture.call(this, id);
  };
  return () => {
    proto.setPointerCapture = setPointerCapture;
    proto.releasePointerCapture = releasePointerCapture;
    proto.hasPointerCapture = hasPointerCapture;
  };
}

export function createReplayer(): Replayer {
  let hover: Element | null = null;
  let captured: Element | null = null;
  let pressBlocked = false;
  let rangeDrag: HTMLInputElement | null = null;
  let pointerButtons = 0;

  const restoreCapture = patchPointerCapture((el) => { captured = el; }, (el) => captured === el);

  const targetAt = (x: number, y: number): Element => captured ?? document.elementFromPoint(x, y) ?? document.body;

  const pointerInit = (x: number, y: number, button: number, mods: number | undefined, related?: Element | null) => ({
    bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, screenX: x, screenY: y,
    button, buttons: pointerButtons, relatedTarget: related ?? null, ...modifiers(mods),
  });

  const pointer = (type: string, el: Element, x: number, y: number, button: number, mods?: number, related?: Element | null) => {
    const init = pointerInit(x, y, button, mods, related);
    return el.dispatchEvent(new PointerEvent(type, { ...init, pointerId: REP_POINTER_ID, pointerType: 'mouse', isPrimary: true }));
  };
  const mouse = (type: string, el: Element, x: number, y: number, button: number, mods?: number, related?: Element | null) =>
    el.dispatchEvent(new MouseEvent(type, { ...pointerInit(x, y, button, mods, related), detail: type === 'click' ? 1 : 0 }));

  const hoverTo = (next: Element, x: number, y: number, mods?: number) => {
    if (hover === next) return;
    const previous = hover;
    hover = next;
    if (previous?.isConnected) {
      pointer('pointerout', previous, x, y, 0, mods, next);
      mouse('mouseout', previous, x, y, 0, mods, next);
    }
    pointer('pointerover', next, x, y, 0, mods, previous);
    mouse('mouseover', next, x, y, 0, mods, previous);
  };

  const blockExternalNavigation = (target: Element) => {
    const anchor = target.closest('a[href]');
    if (!(anchor instanceof HTMLAnchorElement)) return () => {};
    let external = anchor.target === '_blank';
    try {
      external = external || new URL(anchor.href, location.href).origin !== location.origin;
    } catch {
      external = true;
    }
    if (!external) return () => {};
    const guard = (e: Event) => e.preventDefault();
    window.addEventListener('click', guard, true);
    return () => window.removeEventListener('click', guard, true);
  };

  const clickGuarded = (target: HTMLElement) => {
    const release = blockExternalNavigation(target);
    try {
      target.click();
    } finally {
      release();
    }
  };

  const onMove = (input: CbInput) => {
    const { x = 0, y = 0 } = input;
    const target = targetAt(x, y);
    if (!captured && isRepBlocked(target)) return;
    if (pressBlocked) return;
    markRepInput();
    if (rangeDrag?.isConnected) { setRangeFromX(rangeDrag, x); return; }
    hoverTo(target, x, y, input.mods);
    pointer('pointermove', target, x, y, 0, input.mods);
    mouse('mousemove', target, x, y, 0, input.mods);
  };

  const onDown = (input: CbInput) => {
    const { x = 0, y = 0, button = 0 } = input;
    const target = targetAt(x, y);
    pressBlocked = isRepBlocked(target);
    if (pressBlocked) return;
    markRepInput();
    pointerButtons = input.buttons ?? 1 << button;
    hoverTo(target, x, y, input.mods);
    pointer('pointerdown', target, x, y, button, input.mods);
    const notPrevented = mouse('mousedown', target, x, y, button, input.mods);
    if (target instanceof HTMLInputElement && target.type === 'range' && !target.disabled) {
      rangeDrag = target;
      setRangeFromX(target, x);
    }
    if (!notPrevented) return;
    const focusable = target.closest(FOCUSABLE);
    if (focusable instanceof HTMLElement && !isRepBlocked(focusable)) focusable.focus();
    else if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
  };

  const onUp = (input: CbInput) => {
    const { x = 0, y = 0, button = 0 } = input;
    if (pressBlocked) return;
    const target = targetAt(x, y);
    if (!captured && isRepBlocked(target)) return;
    markRepInput();
    pointerButtons = 0;
    pointer('pointerup', target, x, y, button, input.mods);
    mouse('mouseup', target, x, y, button, input.mods);
    if (rangeDrag) { fireChange(rangeDrag); rangeDrag = null; }
    captured = null;
  };

  const onClick = (input: CbInput) => {
    const { x = 0, y = 0, button = 0 } = input;
    const target = targetAt(x, y);
    const dropped = pressBlocked || isRepBlocked(target);
    pressBlocked = false;
    if (dropped) return;
    markRepInput();
    const release = blockExternalNavigation(target);
    try {
      mouse('click', target, x, y, button, input.mods);
    } finally {
      release();
    }
  };

  const onContextMenu = (input: CbInput) => {
    const { x = 0, y = 0 } = input;
    const target = targetAt(x, y);
    if (isRepBlocked(target)) return;
    markRepInput();
    mouse('contextmenu', target, x, y, 2, input.mods);
  };

  const onWheel = (input: CbInput) => {
    const { x = 0, y = 0, dx = 0, dy = 0 } = input;
    const target = targetAt(x, y);
    if (isRepBlocked(target)) return;
    markRepInput();
    const notPrevented = target.dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, deltaX: dx, deltaY: dy, ...modifiers(input.mods),
    }));
    if (notPrevented) scrollableAncestor(target, dx, dy)?.scrollBy({ left: dx, top: dy, behavior: 'instant' });
  };

  const keyTarget = (): Element => document.activeElement ?? document.body;

  const keyInit = (input: CbInput) => ({
    key: input.key ?? '', code: input.code ?? '', bubbles: true, cancelable: true, composed: true, ...modifiers(input.mods),
  });

  const isEscape = (input: CbInput) => input.key === 'Escape' && !(input.mods && input.mods & (MOD_ALT | MOD_CTRL | MOD_META));

  // Keys never reach a blocked region or a dialog's dismiss control; Escape only closes the topmost dialog.
  const keyHeldOff = (input: CbInput, target: Element): boolean => {
    if (!isInRepBlockedRegion(target)) return false;
    if (isEscape(input)) { markRepInput(); escapeTopModal(); }
    return true;
  };

  const onKeyDown = (input: CbInput) => {
    const target = keyTarget();
    if (keyHeldOff(input, target)) return;
    markRepInput();
    const key = input.key ?? '';
    const notPrevented = target.dispatchEvent(new KeyboardEvent('keydown', keyInit(input)));
    if (!notPrevented) return;
    const plain = !(input.mods && input.mods & (MOD_CTRL | MOD_META | MOD_ALT));
    if (key === 'Tab') { moveFocus(target, !!(input.mods && input.mods & MOD_SHIFT)); return; }
    if (target instanceof HTMLSelectElement) { stepSelect(target, key); return; }
    if (isTextField(target) && plain) { editKey(target, key); return; }
    if (key === 'Enter' && (target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement || target.getAttribute('role') === 'button'
      || (target instanceof HTMLInputElement && ['button', 'submit', 'checkbox', 'radio'].includes(target.type)))) {
      clickGuarded(target as HTMLElement);
      return;
    }
    if (key === 'Escape') {
      const dialog = target.closest('dialog[open]') ?? document.querySelector('dialog[open]');
      if (dialog instanceof HTMLDialogElement && !isRepBlocked(dialog)) {
        const cancel = new Event('cancel', { cancelable: true });
        if (dialog.dispatchEvent(cancel)) dialog.close();
      }
    }
  };

  const onKeyUp = (input: CbInput) => {
    const target = keyTarget();
    if (isInRepBlockedRegion(target)) return;
    markRepInput();
    const notPrevented = target.dispatchEvent(new KeyboardEvent('keyup', keyInit(input)));
    if (notPrevented && input.key === ' ' && (target instanceof HTMLButtonElement || target.getAttribute('role') === 'button'
      || (target instanceof HTMLInputElement && ['button', 'submit', 'checkbox', 'radio'].includes(target.type)))) {
      clickGuarded(target as HTMLElement);
    }
  };

  const onText = (input: CbInput) => {
    const text = input.text ?? '';
    const target = keyTarget();
    if (!text || isInRepBlockedRegion(target)) return;
    markRepInput();
    if (isTextField(target)) insertText(target, text);
    else if (target instanceof HTMLSelectElement) selectByText(target, text);
    else if (target instanceof HTMLElement && target.isContentEditable) document.execCommand?.('insertText', false, text);
  };

  return {
    handle(input) {
      switch (input.kind) {
        case 'move': onMove(input); break;
        case 'down': onDown(input); break;
        case 'up': onUp(input); break;
        case 'click': onClick(input); break;
        case 'contextmenu': onContextMenu(input); break;
        case 'wheel': onWheel(input); break;
        case 'keydown': onKeyDown(input); break;
        case 'keyup': onKeyUp(input); break;
        case 'text': onText(input); break;
      }
    },
    destroy() {
      restoreCapture();
      captured = null;
      hover = null;
      rangeDrag = null;
    },
  };
}
